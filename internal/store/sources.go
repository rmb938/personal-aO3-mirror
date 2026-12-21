package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strconv"
	"time"

	"github.com/rmb938/personal-aO3-mirror/internal/model"
)

var ErrNoSource = errors.New("store: no such source")

// ErrStateConflict means a source was not in one of the required states (e.g. it was paused or
// cancelled concurrently). Callers racing with the CLI can treat it as "try again later".
var ErrStateConflict = errors.New("store: source state conflict")

// sourceBaseCols are the sources columns. The member counts are a separate read
// (fillSourceCounts), which scans every membership of the source: fine for status and show, too
// slow for every scheduler round.
const sourceBaseCols = `id, kind, target, filters_json, path, state, backfill_order, poll_interval_s, priority,
	total_works, est_requests, backfill_cursor, created_at, updated_at, last_poll_at, next_poll_at,
	last_full_scan_at, backfill_done_at, last_error`

// goneStatusesSQL is model.GoneStatuses as an SQL list (a test keeps the two equal).
const goneStatusesSQL = `('deleted','hidden','restricted')`

func scanSourceRow(row interface{ Scan(...any) error }) (model.Source, error) {
	var r model.Source
	var poll, created, updated, lastPoll, nextPoll, lastScan, done int64
	err := row.Scan(&r.ID, &r.Kind, &r.Target, &r.FiltersJSON, &r.Path, &r.State, &r.BackfillOrder, &poll,
		&r.Priority, &r.TotalWorks, &r.EstRequests, &r.BackfillCursor, &created, &updated, &lastPoll, &nextPoll,
		&lastScan, &done, &r.LastError)
	if err != nil {
		return r, err
	}
	r.PollInterval = time.Duration(poll) * time.Second
	r.CreatedAt, r.UpdatedAt = unixTime(created), unixTime(updated)
	r.LastPollAt, r.NextPollAt = unixTime(lastPoll), unixTime(nextPoll)
	r.LastFullScanAt, r.BackfillDoneAt = unixTime(lastScan), unixTime(done)
	return r, nil
}

// InsertSource creates a source. It fails with ErrSourceExists if (kind,target,filters) exists.
var ErrSourceExists = errors.New("store: source already exists")

func (s *Tx) InsertSource(ctx context.Context, r model.Source) (int64, error) {
	now := s.unix()
	res, err := s.meta.ExecContext(ctx, `INSERT INTO sources (kind, target, filters_json, path, state,
		backfill_order, poll_interval_s, priority, total_works, est_requests, backfill_cursor, created_at,
		updated_at, next_poll_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
		ON CONFLICT (kind, target, filters_json) DO NOTHING`,
		r.Kind, r.Target, r.FiltersJSON, r.Path, string(r.State), r.BackfillOrder, int64(r.PollInterval/time.Second),
		r.Priority, r.TotalWorks, r.EstRequests, r.BackfillCursor, now, now, zeroUnix(r.NextPollAt))
	if err != nil {
		return 0, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return 0, ErrSourceExists
	}
	id, err := res.LastInsertId()
	s.log.Info("source inserted", "source_id", id, "kind", r.Kind, "state", string(r.State), "total_works", r.TotalWorks)
	return id, err
}

// FindSource returns the id of an existing (kind,target,filters) source, or 0.
func (s *ReadTx) FindSource(ctx context.Context, kind, target, filtersJSON string) (int64, error) {
	var id int64
	err := s.meta.QueryRowContext(ctx, `SELECT id FROM sources WHERE kind = ? AND target = ? AND filters_json = ?`,
		kind, target, filtersJSON).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, nil
	}
	return id, err
}

// GetSource returns one source with its member counts, or ErrNoSource.
func (s *ReadTx) GetSource(ctx context.Context, id int64) (model.Source, error) {
	r, err := s.GetSourceRow(ctx, id)
	if err != nil {
		return r, err
	}
	out := []model.Source{r}
	if err := s.fillSourceCounts(ctx, out); err != nil {
		return r, err
	}
	return out[0], nil
}

// ListSources returns up to limit sources with their member counts, ordered by id, skipping the
// first offset. The counts are read only for the returned page.
func (s *ReadTx) ListSources(ctx context.Context, offset, limit int) (out []model.Source, err error) {
	if offset < 0 || limit < 1 {
		return nil, fmt.Errorf("store: list sources: bad page (offset %d, limit %d)", offset, limit)
	}
	rows, err := s.meta.QueryContext(ctx, `SELECT `+sourceBaseCols+` FROM sources ORDER BY id LIMIT ? OFFSET ?`,
		limit, offset)
	if err != nil {
		return nil, err
	}
	defer func() { err = errors.Join(err, rows.Close()) }()
	for rows.Next() {
		r, err := scanSourceRow(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if err := rows.Close(); err != nil {
		return nil, err
	}
	return out, s.fillSourceCounts(ctx, out)
}

// fillSourceCounts sets the member counts of srcs in one pass over their memberships (each
// source's rows by primary key).
func (s *ReadTx) fillSourceCounts(ctx context.Context, srcs []model.Source) (err error) {
	if len(srcs) == 0 {
		return nil
	}
	byID := make(map[int64]*model.Source, len(srcs))
	args := make([]any, len(srcs))
	for i := range srcs {
		byID[srcs[i].ID] = &srcs[i]
		args[i] = srcs[i].ID
	}
	// only "?,?,..." and the constant status list are concatenated; values are bound args
	rows, err := s.meta.QueryContext(ctx, `SELECT sw.source_id, COUNT(*),
		COALESCE(SUM(w.last_fetched > 0), 0),
		COALESCE(SUM(w.last_fetched > 0 AND w.status NOT IN `+goneStatusesSQL+`), 0),
		COALESCE(SUM(w.status = 'deleted'), 0), COALESCE(SUM(w.status = 'hidden'), 0),
		COALESCE(SUM(w.status = 'restricted'), 0), COALESCE(SUM(sw.missed_rescans > 0), 0)
		FROM source_works sw JOIN works w ON w.id = sw.work_id
		WHERE sw.source_id IN (`+placeholders(len(args))+`) GROUP BY sw.source_id`, args...)
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, rows.Close()) }()
	for rows.Next() {
		var id int64
		var c model.Source
		if err := rows.Scan(&id, &c.MemberWorks, &c.FetchedWorks, &c.MirroredWorks, &c.GoneWorks.Deleted,
			&c.GoneWorks.Hidden, &c.GoneWorks.Restricted, &c.MissedWorks); err != nil {
			return err
		}
		r := byID[id]
		r.MemberWorks, r.FetchedWorks, r.MirroredWorks = c.MemberWorks, c.FetchedWorks, c.MirroredWorks
		r.GoneWorks, r.MissedWorks = c.GoneWorks, c.MissedWorks
	}
	return rows.Err()
}

// CountSources returns the number of sources (any state).
func (s *ReadTx) CountSources(ctx context.Context) (int, error) {
	var n int
	err := s.meta.QueryRowContext(ctx, `SELECT COUNT(*) FROM sources`).Scan(&n)
	return n, err
}

// GetSourceRow is GetSource without the member counts (they are 0),
// for crawl and settings paths that run on every page: the counts scan all of the source's
// memberships.
func (s *ReadTx) GetSourceRow(ctx context.Context, id int64) (model.Source, error) {
	r, err := scanSourceRow(s.meta.QueryRowContext(ctx, `SELECT `+sourceBaseCols+` FROM sources WHERE id = ?`, id))
	if errors.Is(err, sql.ErrNoRows) {
		return r, ErrNoSource
	}
	return r, err
}

// SourceExists reports whether a source row exists (any state), without the member counts.
func (s *ReadTx) SourceExists(ctx context.Context, id int64) (bool, error) {
	var n int
	err := s.meta.QueryRowContext(ctx, `SELECT COUNT(*) FROM sources WHERE id = ?`, id).Scan(&n)
	return n > 0, err
}

// SchedulableSources returns the active and done_backfill sources without member counts
// (they are 0): the scheduler reads them before every job pick.
func (s *ReadTx) SchedulableSources(ctx context.Context) ([]model.Source, error) {
	rows, err := s.meta.QueryContext(ctx, `SELECT `+sourceBaseCols+` FROM sources
		WHERE state IN ('active','done_backfill') ORDER BY id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []model.Source
	for rows.Next() {
		r, err := scanSourceRow(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// SourceWorkCounts returns how many works a source has seen and how many of those were fetched
// (0 and 0 for a source with no members, or none).
func (s *ReadTx) SourceWorkCounts(ctx context.Context, id int64) (seen, fetched int, err error) {
	r := []model.Source{{ID: id}}
	err = s.fillSourceCounts(ctx, r)
	return r[0].MemberWorks, r[0].FetchedWorks, err
}

// ListSourceMembers returns a page of f.SourceID's members matching f, by work ID.
func (s *ReadTx) ListSourceMembers(ctx context.Context, f model.SourceMemberFilter) (out []model.SourceMember, err error) {
	if f.Offset < 0 || f.Limit < 1 {
		return nil, fmt.Errorf("store: list source members: bad page (offset %d, limit %d)", f.Offset, f.Limit)
	}
	where, args := sourceMemberWhere(f)
	rows, err := s.meta.QueryContext(ctx, `SELECT sw.work_id, w.status, sw.missed_rescans, sw.last_seen
		FROM source_works sw JOIN works w ON w.id = sw.work_id`+where+` ORDER BY sw.work_id LIMIT ? OFFSET ?`,
		append(args, f.Limit, f.Offset)...)
	if err != nil {
		return nil, err
	}
	defer func() { err = errors.Join(err, rows.Close()) }()
	for rows.Next() {
		var m model.SourceMember
		var seen int64
		if err := rows.Scan(&m.WorkID, &m.Status, &m.MissedRescans, &seen); err != nil {
			return nil, err
		}
		m.LastSeen = unixTime(seen)
		out = append(out, m)
	}
	return out, rows.Err()
}

// CountSourceMembers returns how many of f.SourceID's members match f (the page is ignored).
func (s *ReadTx) CountSourceMembers(ctx context.Context, f model.SourceMemberFilter) (int, error) {
	where, args := sourceMemberWhere(f)
	var n int
	err := s.meta.QueryRowContext(ctx, `SELECT COUNT(*) FROM source_works sw JOIN works w ON w.id = sw.work_id`+where,
		args...).Scan(&n)
	return n, err
}

// sourceMemberWhere builds the WHERE clause (with a leading space) and its args for f's filters.
func sourceMemberWhere(f model.SourceMemberFilter) (string, []any) {
	q := ` WHERE sw.source_id = ?`
	if f.Gone {
		q += ` AND w.status IN ` + goneStatusesSQL
	}
	if f.Missed {
		q += ` AND sw.missed_rescans > 0`
	}
	return q, []any{f.SourceID}
}

// SetSourceState moves a source to `to` only if its current state is one of `from`.
func (s *Tx) SetSourceState(ctx context.Context, id int64, to model.SourceState, from ...model.SourceState) error {
	q := `UPDATE sources SET state = ?, updated_at = ? WHERE id = ?`
	args := []any{string(to), s.unix(), id}
	if len(from) > 0 {
		q += ` AND state IN (` + placeholders(len(from)) + `)` // only "?,?,..." is concatenated; values are bound args
		for _, f := range from {
			args = append(args, string(f))
		}
	}
	res, err := s.meta.ExecContext(ctx, q, args...)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		cur, err := s.GetSource(ctx, id)
		if err != nil {
			return err
		}
		return fmt.Errorf("%w: source %d is %s, cannot become %s", ErrStateConflict, id, cur.State, to)
	}
	s.log.Info("source state", "source_id", id, "state", string(to))
	return nil
}

// UpdateSourceProgress records totals/cursor/error after listing work. Zero values are written.
func (s *Tx) UpdateSourceProgress(ctx context.Context, r model.Source) error {
	_, err := s.meta.ExecContext(ctx, `UPDATE sources SET total_works = ?, est_requests = ?, backfill_cursor = ?,
		last_poll_at = ?, next_poll_at = ?, last_full_scan_at = ?, backfill_done_at = ?, last_error = ?, updated_at = ?
		WHERE id = ?`, r.TotalWorks, r.EstRequests, r.BackfillCursor, zeroUnix(r.LastPollAt), zeroUnix(r.NextPollAt),
		zeroUnix(r.LastFullScanAt), zeroUnix(r.BackfillDoneAt), r.LastError, s.unix(), r.ID)
	return err
}

// UpdateSourceSettings changes a source's poll interval and priority (user settings).
func (s *Tx) UpdateSourceSettings(ctx context.Context, id int64, poll time.Duration, priority int) error {
	res, err := s.meta.ExecContext(ctx, `UPDATE sources SET poll_interval_s = ?, priority = ?, updated_at = ? WHERE id = ?`,
		int64(poll/time.Second), priority, s.unix(), id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNoSource
	}
	s.log.Info("source settings", "source_id", id, "poll_interval", poll.String(), "priority", priority)
	return nil
}

// DeleteSource removes a source and its memberships (works are kept) after cancelling its jobs.
// Its works that no other source links become unfollowed.
func (s *Tx) DeleteSource(ctx context.Context, id int64) error {
	if _, err := s.CancelSourceJobs(ctx, id); err != nil {
		return err
	}
	// Set-based, before the memberships cascade away: a source can have many thousands.
	unfollowed, err := s.meta.ExecContext(ctx, `UPDATE works SET unfollowed_at = ?
		WHERE unfollowed_at = 0 AND id IN (SELECT work_id FROM source_works WHERE source_id = ?)
		AND NOT EXISTS (SELECT 1 FROM source_works o WHERE o.work_id = works.id AND o.source_id != ?)`,
		s.unix(), id, id)
	if err != nil {
		return err
	}
	if n, _ := unfollowed.RowsAffected(); n > 0 {
		s.log.Info("works unfollowed", "source_id", id, "works", n)
	}
	res, err := s.meta.ExecContext(ctx, `DELETE FROM sources WHERE id = ?`, id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNoSource
	}
	s.log.Info("source deleted", "source_id", id)
	return nil
}

// LinkSourceWorks records that works appeared in a source's listing: new memberships are
// added and every one's last_seen is set to now. It returns how many were new to the source.
// Only listing sightings call it; a work fetch uses AddSourceWork, which never refreshes
// last_seen (so rescans can tell a work that left the source).
func (s *Tx) LinkSourceWorks(ctx context.Context, sourceID int64, workIDs []int64) (int, error) {
	now := s.unix()
	added := 0
	for _, w := range workIDs {
		res, err := s.meta.ExecContext(ctx, `INSERT INTO source_works (source_id, work_id, first_seen, last_seen) VALUES (?,?,?,?)
			ON CONFLICT (source_id, work_id) DO NOTHING`, sourceID, w, now, now)
		if err != nil {
			return added, err
		}
		if n, _ := res.RowsAffected(); n == 1 {
			added++
			if err := s.followWork(ctx, w); err != nil {
				return added, err
			}
			continue
		}
		if _, err := s.meta.ExecContext(ctx, `UPDATE source_works SET last_seen = ?, missed_rescans = 0
			WHERE source_id = ? AND work_id = ?`, now, sourceID, w); err != nil {
			return added, err
		}
	}
	return added, nil
}

// AddSourceWork makes a work a member of a source if it is not one yet (a fetch for that
// source, e.g. a single-work source). An existing membership is left alone: last_seen and
// missed_rescans only change on listing sightings and rescans, so a fetch never keeps a work
// in a source whose listing stopped showing it.
func (s *Tx) AddSourceWork(ctx context.Context, sourceID, workID int64) error {
	now := s.unix()
	res, err := s.meta.ExecContext(ctx, `INSERT INTO source_works (source_id, work_id, first_seen, last_seen) VALUES (?,?,?,?)
		ON CONFLICT (source_id, work_id) DO NOTHING`, sourceID, workID, now, now)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 1 {
		return s.followWork(ctx, workID)
	}
	return nil
}

// followWork clears a work's unfollowed_at: a source just linked it. Every insert into
// source_works calls it (a work stored with no source starts unfollowed).
func (s *Tx) followWork(ctx context.Context, workID int64) error {
	res, err := s.meta.ExecContext(ctx, `UPDATE works SET unfollowed_at = 0 WHERE id = ? AND unfollowed_at != 0`, workID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 1 {
		s.log.Info("work followed again", "work_id", workID)
	}
	return nil
}

// unfollowWorks sets unfollowed_at to now on each of works that no source links any more. Every
// delete from source_works calls it with the works it removed (DeleteSource does the same in
// one statement).
func (s *Tx) unfollowWorks(ctx context.Context, works ...int64) error {
	now := s.unix()
	for _, id := range works {
		res, err := s.meta.ExecContext(ctx, `UPDATE works SET unfollowed_at = ? WHERE id = ? AND unfollowed_at = 0
			AND NOT EXISTS (SELECT 1 FROM source_works sw WHERE sw.work_id = works.id)`, now, id)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 1 {
			s.log.Info("work unfollowed", "work_id", id)
		}
	}
	return nil
}

// MissedRescansToDrop is how many finished rescans in a row must miss a member work before a
// successful fetch of it drops the membership. One miss alone can be a work that shifted into
// an already-walked page during the hours-long walk.
const MissedRescansToDrop = 2

// RecordMissedRescan counts one more finished rescan of a source for every ok member work whose
// last listing sighting in it is before since, and returns those works in check. The caller
// fetches each one: a deleted/hidden answer marks the work (it stays a member and is no longer
// counted), and a successful fetch drops the membership once the count reaches
// MissedRescansToDrop (DropMissedSourceWorks). A listing sighting or a revival resets the count.
//
// A work whose last fetch gave up (fetch_failed_at set: adult gate, too large, parse failure...)
// cannot be checked, and checking it again would only spend a request on the same failure, so
// at MissedRescansToDrop it is dropped without one (counted in dropped, not returned in check).
func (s *Tx) RecordMissedRescan(ctx context.Context, sourceID int64, since time.Time) (check []int64, dropped int64, err error) {
	const okMember = `source_id = ? AND last_seen < ?
		AND EXISTS (SELECT 1 FROM works w WHERE w.id = source_works.work_id AND w.status = 'ok'`
	if _, err := s.meta.ExecContext(ctx, `UPDATE source_works SET missed_rescans = missed_rescans + 1
		WHERE `+okMember+`)`, sourceID, since.Unix()); err != nil {
		return nil, 0, err
	}
	gone, err := queryInt64s(ctx, s.meta, `DELETE FROM source_works WHERE missed_rescans >= ? AND `+okMember+`
		AND w.fetch_failed_at != 0) RETURNING work_id`, MissedRescansToDrop, sourceID, since.Unix())
	if err != nil {
		return nil, 0, err
	}
	if err := s.unfollowWorks(ctx, gone...); err != nil {
		return nil, 0, err
	}
	dropped = int64(len(gone))
	check, err = queryInt64s(ctx, s.meta, `SELECT work_id FROM source_works WHERE `+okMember+`)
		ORDER BY work_id`, sourceID, since.Unix())
	return check, dropped, err
}

// OkSourceMembers returns how many of a source's member works have status ok (the ones its
// listing is expected to show).
func (s *ReadTx) OkSourceMembers(ctx context.Context, sourceID int64) (int, error) {
	var n int
	err := s.meta.QueryRowContext(ctx, `SELECT COUNT(*) FROM source_works sw JOIN works w ON w.id = sw.work_id
		WHERE sw.source_id = ? AND w.status = 'ok'`, sourceID).Scan(&n)
	return n, err
}

// DropMissedSourceWorks removes a work from every source whose last MissedRescansToDrop
// rescans in a row missed it. Call it only after a fetch found the work on AO3: it left those
// sources rather than being deleted. The work itself is kept. It returns how many were dropped.
func (s *Tx) DropMissedSourceWorks(ctx context.Context, workID int64) (int64, error) {
	res, err := s.meta.ExecContext(ctx, `DELETE FROM source_works WHERE work_id = ? AND missed_rescans >= ?`,
		workID, MissedRescansToDrop)
	if err != nil {
		return 0, err
	}
	return s.droppedMembers(ctx, res, workID)
}

// droppedMembers returns how many memberships of workID a delete removed, marking the work
// unfollowed when it removed any and none is left.
func (s *Tx) droppedMembers(ctx context.Context, res sql.Result, workID int64) (int64, error) {
	n, err := res.RowsAffected()
	if err != nil || n == 0 {
		return n, err
	}
	return n, s.unfollowWorks(ctx, workID)
}

// DropLeftSeriesSourceWorks removes a work from every series source whose series is not in
// series (the series its own page names). Call it only after a fetch stored the work's page:
// that page is the authority for its series, so a series source loses the work at once, not
// after MissedRescansToDrop rescans. It returns how many were dropped.
func (s *Tx) DropLeftSeriesSourceWorks(ctx context.Context, workID int64, series []int64) (int64, error) {
	q := `DELETE FROM source_works WHERE work_id = ? AND source_id IN (SELECT id FROM sources WHERE kind = 'series'`
	args := []any{workID}
	if len(series) > 0 {
		q += ` AND target NOT IN (` + placeholders(len(series)) + `)` // only "?,?,..." is concatenated
		for _, id := range series {
			args = append(args, strconv.FormatInt(id, 10))
		}
	}
	res, err := s.meta.ExecContext(ctx, q+`)`, args...)
	if err != nil {
		return 0, err
	}
	return s.droppedMembers(ctx, res, workID)
}

// SourceWorksNeedingFetch returns a source's member works that are ok and were never fetched or
// changed since their last fetch (by revised date, chapters or words).
//
// Works whose last fetch failed after failedBefore are skipped (they would fail the same way
// every poll), and the rest come least recently checked first, so a backlog rotates instead of
// the same lowest ids filling the limit forever.
func (s *ReadTx) SourceWorksNeedingFetch(ctx context.Context, sourceID int64, failedBefore time.Time, limit int) ([]int64, error) {
	return queryInt64s(ctx, s.meta, `SELECT w.id FROM source_works sw JOIN works w ON w.id = sw.work_id
		WHERE sw.source_id = ? AND w.status = 'ok' AND w.fetch_failed_at < ?
		  AND (w.last_fetched = 0 OR w.fetched_revised != w.revised_at
			OR w.fetched_chapters != w.chapters_posted OR w.fetched_words != w.words)
		ORDER BY w.last_checked, w.id LIMIT ?`, sourceID, failedBefore.Unix(), limit)
}
