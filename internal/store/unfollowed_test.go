package store

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/rmb938/personal-aO3-mirror/internal/model"
)

// unfollowedAt reads a work's unfollowed_at (unix seconds; 0 while a source follows it).
func unfollowedAt(t *testing.T, s *testStore, workID int64) int64 {
	t.Helper()
	var at int64
	require.NoError(t, s.meta.QueryRow(`SELECT unfollowed_at FROM works WHERE id = ?`, workID).Scan(&at))
	return at
}

// requireUnfollowedInvariant checks that exactly the works with no membership are unfollowed.
func requireUnfollowedInvariant(t *testing.T, s *testStore) {
	t.Helper()
	var bad int
	require.NoError(t, s.meta.QueryRow(`SELECT COUNT(*) FROM works
		WHERE (unfollowed_at > 0) = EXISTS (SELECT 1 FROM source_works sw WHERE sw.work_id = works.id)`).Scan(&bad))
	require.Zero(t, bad, "unfollowed_at out of step with source_works")
}

// Every way a work enters or leaves its last source keeps unfollowed_at in step.
func TestUnfollowedFollowsMemberships(t *testing.T) {
	s, clk, _ := openTest(t)
	ctx := context.Background()
	stored := clk.t.Unix()

	// Stored with no source: unfollowed from then. Linking follows it.
	_, err := s.UpsertWork(ctx, fixtureWork(1), model.FromBlurb, 1)
	require.NoError(t, err)
	require.Equal(t, stored, unfollowedAt(t, s, 1))
	tagA := addSource(t, s, "Fixture Tag A", model.SourceActive, 0)
	tagB := addSource(t, s, "Fixture Tag B", model.SourceActive, 0)
	_, err = s.LinkSourceWorks(ctx, tagA, []int64{1})
	require.NoError(t, err)
	require.Zero(t, unfollowedAt(t, s, 1))
	require.NoError(t, s.AddSourceWork(ctx, tagB, 1))
	requireUnfollowedInvariant(t, s)

	// Removing one of two sources keeps it followed; removing the last unfollows it then.
	clk.t = clk.t.Add(time.Hour)
	require.NoError(t, s.DeleteSource(ctx, tagA))
	require.Zero(t, unfollowedAt(t, s, 1))
	clk.t = clk.t.Add(time.Hour)
	require.NoError(t, s.DeleteSource(ctx, tagB))
	require.Equal(t, clk.t.Unix(), unfollowedAt(t, s, 1))
	requireUnfollowedInvariant(t, s)

	// A source linking it again (a fetch for it) follows it again.
	tagC := addSource(t, s, "Fixture Tag C", model.SourceActive, 0)
	require.NoError(t, s.AddSourceWork(ctx, tagC, 1))
	require.Zero(t, unfollowedAt(t, s, 1))

	// Dropped after missed rescans: unfollowed at the drop.
	_, err = s.meta.Exec(`UPDATE source_works SET missed_rescans = ? WHERE work_id = 1`, MissedRescansToDrop)
	require.NoError(t, err)
	clk.t = clk.t.Add(time.Hour)
	n, err := s.DropMissedSourceWorks(ctx, 1)
	require.NoError(t, err)
	require.EqualValues(t, 1, n)
	require.Equal(t, clk.t.Unix(), unfollowedAt(t, s, 1))

	// Dropped from a series it left.
	ser := addSource(t, s, "77", model.SourceActive, 0)
	_, err = s.meta.Exec(`UPDATE sources SET kind = 'series' WHERE id = ?`, ser)
	require.NoError(t, err)
	require.NoError(t, s.AddSourceWork(ctx, ser, 1))
	require.Zero(t, unfollowedAt(t, s, 1))
	clk.t = clk.t.Add(time.Hour)
	_, err = s.DropLeftSeriesSourceWorks(ctx, 1, nil)
	require.NoError(t, err)
	require.Equal(t, clk.t.Unix(), unfollowedAt(t, s, 1))

	// Dropped without a check at the second miss of a work whose fetch keeps giving up.
	_, err = s.LinkSourceWorks(ctx, tagC, []int64{1})
	require.NoError(t, err)
	require.NoError(t, s.MarkWorkFetchFailed(ctx, 1))
	clk.t = clk.t.Add(time.Hour)
	since := clk.t
	for range MissedRescansToDrop {
		_, _, err = s.RecordMissedRescan(ctx, tagC, since)
		require.NoError(t, err)
	}
	require.Equal(t, clk.t.Unix(), unfollowedAt(t, s, 1))

	// A status-only row for an unknown work and a too-large marker are stored in no source.
	require.NoError(t, s.SetWorkStatus(ctx, 2, model.StatusDeleted))
	require.NoError(t, s.MarkWorkTooLarge(ctx, 3))
	require.Equal(t, clk.t.Unix(), unfollowedAt(t, s, 2))
	require.Equal(t, clk.t.Unix(), unfollowedAt(t, s, 3))
	requireUnfollowedInvariant(t, s)

	// A later drop never moves the time a work already unfollowed left.
	clk.t = clk.t.Add(time.Hour)
	require.NoError(t, s.unfollowWorks(ctx, 1))
	require.Equal(t, since.Unix(), unfollowedAt(t, s, 1))
}

// The filter and sort find the unfollowed works, most recently unfollowed first.
func TestFindWorksUnfollowed(t *testing.T) {
	s, clk, _ := openTest(t)
	ctx := context.Background()
	src := addSource(t, s, "Fixture Tag", model.SourceActive, 0)
	for id := int64(1); id <= 3; id++ {
		clk.t = clk.t.Add(time.Hour)
		_, err := s.UpsertWork(ctx, fixtureWork(id), model.FromBlurb, 1)
		require.NoError(t, err)
	}
	_, err := s.LinkSourceWorks(ctx, src, []int64{2})
	require.NoError(t, err)

	ids := func(f model.WorkFilter) []int64 {
		f.Limit = 10
		rows, err := s.FindWorks(ctx, f)
		require.NoError(t, err)
		out := []int64{}
		for _, r := range rows {
			out = append(out, r.ID)
		}
		return out
	}
	require.Equal(t, []int64{3, 1}, ids(model.WorkFilter{Unfollowed: new(true), Sort: model.WorkSortUnfollowed}))
	require.Equal(t, []int64{1, 3}, ids(model.WorkFilter{Unfollowed: new(true), Sort: model.WorkSortUnfollowed,
		Direction: model.SortAsc}))
	require.Equal(t, []int64{2}, ids(model.WorkFilter{Unfollowed: new(false)}))
	n, err := s.CountWorks(ctx, model.WorkFilter{Unfollowed: new(true)})
	require.NoError(t, err)
	require.Equal(t, 2, n)

	row, err := s.Work(ctx, 3)
	require.NoError(t, err)
	require.Equal(t, clk.t.Unix(), row.UnfollowedAt.Unix())
	row, err = s.Work(ctx, 2)
	require.NoError(t, err)
	require.True(t, row.UnfollowedAt.IsZero())

	c, err := s.Counts(ctx)
	require.NoError(t, err)
	require.Equal(t, 2, c.WorksUnfollowed)
}

// 0014 marks works already in no source unfollowed, and leaves members followed.
func TestMigrateUnfollowed(t *testing.T) {
	dir := t.TempDir()
	ctx := context.Background()
	old := openAt(t, dir, 13)
	_, err := old.meta.ExecContext(ctx, `INSERT INTO works (id, first_seen) VALUES (1, 1), (2, 1)`)
	require.NoError(t, err)
	_, err = old.meta.ExecContext(ctx, `INSERT INTO sources (id, kind, target, filters_json, path, state, backfill_order,
		poll_interval_s, priority, total_works, est_requests, backfill_cursor, created_at, updated_at)
		VALUES (1, 'tag', 'Fixture Tag', '{}', '/tags/x/works', 'active', '', 3600, 0, 0, 0, '{}', 1, 1)`)
	require.NoError(t, err)
	_, err = old.meta.ExecContext(ctx, `INSERT INTO source_works (source_id, work_id, first_seen, last_seen) VALUES (1, 1, 1, 1)`)
	require.NoError(t, err)
	require.NoError(t, old.meta.Close())

	before := time.Now().Unix()
	st, err := Open(ctx, rootAt(t, dir), Options{})
	require.NoError(t, err)
	defer func() { require.NoError(t, st.Close()) }()
	s := &testStore{Tx: st.AutoCommitForTestOnly(), st: st, meta: st.meta, content: st.content}
	require.Zero(t, unfollowedAt(t, s, 1), "a member stays followed")
	require.GreaterOrEqual(t, unfollowedAt(t, s, 2), before, "a work in no source gets the migration time")
	requireUnfollowedInvariant(t, s)
}
