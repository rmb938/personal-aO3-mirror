package e2eseed

import (
	"context"
	"fmt"
	"strconv"
	"time"

	"github.com/rmb938/personal-aO3-mirror/internal/controllers"
	"github.com/rmb938/personal-aO3-mirror/internal/jobs"
	"github.com/rmb938/personal-aO3-mirror/internal/model"
	"github.com/rmb938/personal-aO3-mirror/internal/store"
)

// The seeded sources' keys in Seeded.Sources: one source in each state.
const (
	SourceActive  = "active"  // a tag source mid-backfill, with filters, a last error and a job in each state
	SourcePending = "pending" // a user source waiting for `source confirm`
	SourcePaused  = "paused"  // a collection source with a parked job
	SourceStopped = "stopped" // a cancelled bookmarks source; its queued job was cancelled
	SourceDone    = "done"    // a single-work source (WorkAnonymous) whose backfill is done
)

// The seeded source adds' keys in Seeded.SourceAdds (their job IDs), one for each way
// /source-adds/[job_id] shows an add.
const (
	SourceAddQueued  = "queued"  // waiting for the daemon
	SourceAddDone    = "done"    // added SourceActive
	SourceAddConfirm = "confirm" // added SourcePending, which waits for `source confirm`
	SourceAddExists  = "exists"  // failed: SourceActive already was a source
	SourceAddFailed  = "failed"  // failed: AO3 had no such page
)

// No source is a series: SeriesPartial must stay out of every source to be listed as a partial
// series on the status page.

// Work IDs only the seeded jobs name: no work row has them.
const (
	jobWorkRunning int64 = 1601
	jobWorkRetry   int64 = 1602
)

// sourceRow is a seeded source, the progress recorded on it, and its jobs.
type sourceRow struct {
	key      string
	src      model.Source
	cursor   controllers.SourceCursor
	progress func(now time.Time, s *model.Source)
	works    []int64 // works the source lists
	jobs     []seedJob
}

// seedJob is a seeded job and the state it is left in.
type seedJob struct {
	kind   string
	target int64
	class  int
	key    func(sourceID int64) string
	state  string // a model.Job* state; a queued job with an error is a retry waiting its turn
	err    string // last error, "code: detail"
}

func sourceRows() []sourceRow {
	return []sourceRow{
		{
			key: SourceActive,
			src: model.Source{Kind: "tag", Target: "Fixture Fandom", FiltersJSON: `{"work_search[complete]":["T"]}`,
				Path: "/tags/Fixture Fandom/works", State: model.SourceActive, BackfillOrder: "kudos_desc",
				PollInterval: 6 * time.Hour, Priority: 5, TotalWorks: 120, EstRequests: 132},
			cursor: controllers.SourceCursor{NextPage: 3, Order: "kudos_desc"},
			progress: func(now time.Time, s *model.Source) {
				s.LastPollAt, s.NextPollAt = now.Add(-time.Hour), now.Add(5*time.Hour)
				s.LastError = "unexpected_response: fixture listing error"
			},
			works: []int64{WorkChaptered, WorkOneShot, WorkHostile},
			jobs: []seedJob{
				{kind: jobs.KindPoll, target: 1, class: jobs.ClassPoll, state: model.JobDone,
					key: func(id int64) string { return jobs.PollKey(id, 1) }},
				{kind: jobs.KindBackfill, target: 3, class: jobs.ClassBackfill, state: model.JobQueued,
					key: func(id int64) string { return jobs.BackfillKey(id, "", 3) }},
				{kind: jobs.KindWork, target: jobWorkRunning, class: jobs.ClassBackfill, state: model.JobRunning,
					key: func(int64) string { return jobs.WorkKey(jobWorkRunning) }},
				{kind: jobs.KindWork, target: jobWorkRetry, class: jobs.ClassBackfill, state: model.JobQueued,
					err: "rate_limited: fixture retry", key: func(int64) string { return jobs.WorkKey(jobWorkRetry) }},
				{kind: jobs.KindWork, target: seriesMissing, class: jobs.ClassBackfill, state: model.JobFailed,
					err: "not_found: fixture failure", key: func(int64) string { return jobs.WorkKey(seriesMissing) }},
			},
		},
		{
			key: SourcePending,
			src: model.Source{Kind: "user", Target: "fixture_author", FiltersJSON: "{}", Path: "/users/fixture_author/works",
				State: model.SourcePendingConfirm, BackfillOrder: "revised_desc", PollInterval: 24 * time.Hour,
				TotalWorks: 6000, EstRequests: 6300},
			cursor: controllers.SourceCursor{NextPage: 2, Order: "revised_desc"},
		},
		{
			key: SourcePaused,
			src: model.Source{Kind: "collection", Target: "fixture_collection", FiltersJSON: "{}",
				Path: "/collections/fixture_collection/works", State: model.SourcePaused, BackfillOrder: "kudos_desc",
				PollInterval: 12 * time.Hour, TotalWorks: 40, EstRequests: 42},
			cursor: controllers.SourceCursor{NextPage: 2, Order: "kudos_desc"},
			works:  []int64{WorkHostile},
			jobs: []seedJob{{kind: jobs.KindBackfill, target: 2, class: jobs.ClassBackfill, state: model.JobQueued,
				key: func(id int64) string { return jobs.BackfillKey(id, "", 2) }}},
		},
		{
			key: SourceStopped,
			src: model.Source{Kind: "user_bookmarks", Target: "fixture_author", FiltersJSON: "{}",
				Path: "/users/fixture_author/bookmarks", State: model.SourceCancelled, BackfillOrder: "kudos_desc",
				PollInterval: 24 * time.Hour, TotalWorks: -1, EstRequests: -1},
			jobs: []seedJob{{kind: jobs.KindPoll, target: 1, class: jobs.ClassPoll, state: model.JobCancelled,
				key: func(id int64) string { return jobs.PollKey(id, 1) }}},
		},
		{
			key: SourceDone,
			src: model.Source{Kind: "work", Target: strconv.FormatInt(WorkAnonymous, 10), FiltersJSON: "{}",
				Path: "/works/" + strconv.FormatInt(WorkAnonymous, 10), State: model.SourceDoneBackfill,
				BackfillOrder: "kudos_desc", PollInterval: 24 * time.Hour, TotalWorks: 1, EstRequests: 1},
			cursor: controllers.SourceCursor{NextPage: 0, Order: "kudos_desc"},
			progress: func(now time.Time, s *model.Source) {
				s.LastPollAt, s.NextPollAt = now.Add(-2*time.Hour), now.Add(22*time.Hour)
				s.LastFullScanAt, s.BackfillDoneAt = now.Add(-48*time.Hour), now.Add(-47*time.Hour)
			},
			works: []int64{WorkAnonymous},
			jobs: []seedJob{{kind: jobs.KindPoll, target: 1, class: jobs.ClassPoll, state: model.JobDone,
				key: func(id int64) string { return jobs.PollKey(id, 1) }}},
		},
	}
}

// seedSources writes the sources, their jobs, a job of no source, a stopped daemon's
// heartbeat and a few AO3 requests, and returns the sources' IDs by key. ui-server runs no
// scheduler, so all of it stays as seeded.
func seedSources(ctx context.Context, tx *store.Tx, now time.Time) (map[string]int64, error) {
	ids := map[string]int64{}
	var failed int64
	for _, row := range sourceRows() {
		src := row.src
		if row.cursor != (controllers.SourceCursor{}) {
			src.BackfillCursor = row.cursor.JSON()
		}
		id, err := tx.InsertSource(ctx, src)
		if err != nil {
			return nil, fmt.Errorf("source %s: %w", row.key, err)
		}
		ids[row.key] = id
		if row.progress != nil {
			src.ID = id
			row.progress(now, &src)
			if err := tx.UpdateSourceProgress(ctx, src); err != nil {
				return nil, err
			}
		}
		if _, err := tx.LinkSourceWorks(ctx, id, row.works); err != nil {
			return nil, err
		}
		for _, j := range row.jobs {
			jobID, err := seedJobRow(ctx, tx, id, j, now)
			if err != nil {
				return nil, fmt.Errorf("source %s: %s job: %w", row.key, j.kind, err)
			}
			if j.state == model.JobFailed {
				failed = jobID
			}
		}
	}
	tag := seedJob{kind: jobs.KindTagInfo, target: 1, class: jobs.ClassTagInfo, state: model.JobDone,
		key: func(int64) string { return jobs.TagKey(1) }}
	if _, err := seedJobRow(ctx, tx, 0, tag, now); err != nil {
		return nil, err
	}
	if err := tx.SetHeartbeat(ctx, model.Heartbeat{PID: 4242, Phase: model.DaemonStopped, Interval: 10 * time.Second,
		SlowFactor: 1, DayCount: 37, DailyBudget: 2000}); err != nil {
		return nil, err
	}
	for i, r := range []store.RequestRow{
		{Kind: "listing", Path: "/tags/hash-fixture/works", Status: 200, Class: "ok", Reason: "ok", Bytes: 52000},
		{Kind: "work", Path: "/works/1602", Status: 429, Class: "rate_limited", Reason: "fixture reason", Bytes: 900},
		{Kind: "work", Path: "/works/1501", Status: 404, Class: "not_found", Reason: "fixture reason", Bytes: 1200, JobID: failed},
	} {
		r.Time = now.Add(time.Duration(i-10) * time.Minute)
		r.ReqID = "fixture-req-" + strconv.Itoa(i+1)
		r.Duration, r.Waited = 800*time.Millisecond, 10*time.Second
		if err := tx.InsertRequest(ctx, r); err != nil {
			return nil, err
		}
	}
	return ids, nil
}

// seedSourceAdds writes a source add in each state /source-adds/[job_id] shows, for the sources
// sources (by key) that seedSources wrote, and returns their job IDs by key. A done add's result
// is its done event's detail, as the scheduler records it.
func seedSourceAdds(ctx context.Context, tx *store.Tx, now time.Time, sources map[string]int64) (map[string]int64, error) {
	done := func(source string, blurbs int, est controllers.Estimate) *controllers.SourceAddDetail {
		return &controllers.SourceAddDetail{SourceID: new(sources[source]), State: new(string(sourceState(source))),
			Blurbs: new(blurbs), Estimate: &est}
	}
	adds := []struct {
		key    string
		state  string
		err    string
		detail *controllers.SourceAddDetail
	}{
		{key: SourceAddQueued, state: model.JobQueued},
		{key: SourceAddDone, state: model.JobDone, detail: done(SourceActive, 20, controllers.Estimate{Total: 120,
			Pages: 6, ListingRequests: 5, WorkFetches: 100, Requests: 105, Duration: 105 * 10 * time.Second,
			DiskBytes: 100 << 20})},
		{key: SourceAddConfirm, state: model.JobDone, detail: done(SourcePending, 20, controllers.Estimate{Total: 6000,
			Pages: 300, ListingRequests: 299, WorkFetches: 5980, Requests: 6279, Duration: 6279 * 10 * time.Second,
			DiskBytes: 6 << 30})},
		{key: SourceAddExists, state: model.JobFailed,
			err: string(controllers.CodeSourceExists) + ":" + strconv.FormatInt(sources[SourceActive], 10)},
		{key: SourceAddFailed, state: model.JobFailed, err: string(controllers.CodeNotFound)},
	}
	ids := map[string]int64{}
	for i, a := range adds {
		// The add's row is only kept while it waits (a finished add's is gone, as after the
		// daemon ran it); no scheduler runs, so the queued one's URL is never fetched.
		addID := int64(900 + i)
		if a.state == model.JobQueued {
			var err error
			if addID, err = tx.InsertSourceAdd(ctx, store.SourceAdd{URL: "/tags/Fixture Queued Tag/works"}); err != nil {
				return nil, err
			}
		}
		j := seedJob{kind: jobs.KindSourceAdd, target: addID, class: jobs.ClassOnDemand, state: a.state, err: a.err,
			key: func(int64) string { return jobs.SourceAddKey("fixture-" + strconv.Itoa(i)) }}
		id, err := seedJobRow(ctx, tx, 0, j, now)
		if err != nil {
			return nil, fmt.Errorf("source add %s: %w", a.key, err)
		}
		if a.detail != nil {
			if err := tx.JobEvent(ctx, id, model.JobEventDone, a.detail); err != nil {
				return nil, err
			}
		}
		ids[a.key] = id
	}
	return ids, nil
}

// sourceState is the state the seeded source key is left in.
func sourceState(key string) model.SourceState {
	for _, row := range sourceRows() {
		if row.key == key {
			return row.src.State
		}
	}
	panic("no seeded source " + key)
}

// seedJobRow enqueues a job for source sourceID (0: none) and moves it to j.state.
func seedJobRow(ctx context.Context, tx *store.Tx, sourceID int64, j seedJob, now time.Time) (int64, error) {
	id, created, err := tx.EnqueueJob(ctx, store.NewJob{Kind: j.kind, SourceID: sourceID, Target: j.target,
		Priority: j.class, DedupeKey: j.key(sourceID)})
	if err != nil {
		return 0, err
	}
	if !created {
		return 0, fmt.Errorf("job %d already queued", id)
	}
	switch j.state {
	case model.JobQueued:
		if j.err == "" {
			return id, nil
		}
		// A retry: one attempt made, the next held back.
		if _, err := tx.ClaimJob(ctx, id, now); err != nil {
			return 0, err
		}
		_, err = tx.RetryJob(ctx, id, now.Add(30*time.Minute), j.err)
		return id, err
	case model.JobCancelled:
		_, err = tx.CancelSourceJobs(ctx, sourceID)
		return id, err
	}
	if _, err := tx.ClaimJob(ctx, id, now.Add(-time.Minute)); err != nil {
		return 0, err
	}
	if j.state == model.JobRunning {
		return id, nil
	}
	return id, tx.FinishJob(ctx, id, j.state, j.err)
}
