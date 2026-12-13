package controllers

import (
	"context"
	"strconv"
	"time"

	"github.com/rmb938/personal-aO3-mirror/internal/httpx"
	"github.com/rmb938/personal-aO3-mirror/internal/jobs"
	"github.com/rmb938/personal-aO3-mirror/internal/model"
	"github.com/rmb938/personal-aO3-mirror/internal/parse"
	"github.com/rmb938/personal-aO3-mirror/internal/store"
)

// FetchSeriesInfo fetches page 1 of a non-source series: description, notes, stats and
// creators. Blurbs refresh only works we already mirror (no new works are added), and mirrored
// works the page no longer lists are queued for a fetch, which settles their series. Everything
// the page says is stored in one transaction. final says this is the job's last attempt.
func (c *Controllers) FetchSeriesInfo(ctx context.Context, id int64, final bool) (*SeriesInfoDetail, error) {
	if id <= 0 {
		return nil, PermanentError{Code: CodeBadSeriesID}
	}
	target := strconv.FormatInt(id, 10)
	// markFetched records an attempt that produced no metadata, so the next try waits for
	// series.info_ttl instead of being queued again every minute.
	markFetched := func() error {
		return c.store.InTx(ctx, func(ctx context.Context, tx *store.Tx) error { return tx.MarkSeriesFetched(ctx, id) })
	}
	resp, err := c.ao3Get(ctx, httpx.KindSeries, "/series/"+target)
	if err != nil {
		return nil, markIfGivingUp(ctx, err, final, markFetched)
	}
	detail := &SeriesInfoDetail{SeriesID: new(id), Class: new(string(resp.Class)), ReqID: new(resp.ReqID)}
	switch resp.Class {
	case httpx.ClassNotFound, httpx.ClassRestricted, httpx.ClassHidden:
		return detail, markFetched()
	}
	if err := outcome(resp); err != nil {
		return detail, markIfGivingUp(ctx, err, final, markFetched)
	}
	ser, rep, err := parse.ParseSeries(id, resp.Body, c.options.Now())
	c.logger(ctx).Debug("parse report", append([]any{"req_id", resp.ReqID, "series_id", id}, rep.Attrs()...)...)
	if err != nil {
		c.saveSkeleton(ctx, "series", target, resp.Body)
		if uerr := markFetched(); uerr != nil {
			return detail, uerr
		}
		return detail, parseUnexpected(rep.Missing)
	}
	// Record every work on the page in series_works, mirrored or not (ids and part numbers only,
	// no extra requests), so partial series can name the works they are missing.
	members := make([]store.SeriesMember, 0, len(ser.Listing.Blurbs))
	for _, b := range ser.Listing.Blurbs {
		m := store.SeriesMember{WorkID: b.ID}
		for _, p := range b.Series {
			if p.ID == id {
				m.Position = p.Position
			}
		}
		members = append(members, m)
	}
	refreshed, refetch := 0, 0
	if err := c.store.InTx(ctx, func(ctx context.Context, tx *store.Tx) error {
		if err := tx.UpsertSeries(ctx, ser.Series); err != nil {
			return err
		}
		if err := tx.SetSeriesMembers(ctx, id, members); err != nil {
			return err
		}
		// Mirrored works the page no longer lists are fetched again. Only page 1 is read: a
		// longer series' other pages aren't known, so it is left alone, as is a page with
		// blurbs we couldn't read (they might be the works it seems to leave out).
		if ser.Listing.Pagination.Last <= 1 && ser.Listing.Skipped == 0 {
			listed := make([]int64, len(members))
			for i, m := range members {
				listed[i] = m.WorkID
			}
			n, err := refetchUnlistedSeriesWorks(ctx, tx, id, 0, listed, c.options.Now())
			if err != nil {
				return err
			}
			refetch = n
		}
		for _, b := range ser.Listing.Blurbs {
			known, err := tx.WorkExists(ctx, b.ID)
			if err != nil {
				return err
			}
			if !known {
				continue
			}
			if _, err := tx.UpsertWork(ctx, b, model.FromBlurb, parse.Version); err != nil {
				return err
			}
			refreshed++
		}
		// After the blurbs: the revision covered includes what this page just refreshed.
		return tx.MarkSeriesFetched(ctx, id)
	}); err != nil {
		return detail, err
	}
	detail.WorksCount, detail.KnownWorksRefreshed, detail.MembersSeen = new(ser.WorksCount), new(refreshed), new(len(members))
	detail.UnlistedRefetched = new(refetch)
	if refetch > 0 {
		c.logger(ctx).Info("series page no longer lists mirrored works; queued their fetches",
			"series_id", id, "works", refetch)
	}
	return detail, nil
}

// refetchUnlistedSeriesWorks queues a fetch of each of the series' mirrored works that listed
// (every work id on the whole series listing) leaves out, for sourceID (0: none), and returns how
// many fetches it queued (a work already queued counts once). A mirrored work the listing no
// longer shows may have moved to another series, left this one or gone from AO3; its own page is
// the authority for its series, and a move changes nothing polls look at, so the fetch settles it.
// Works fetched within store.UnlistedRefetchBackoff of now are left alone.
func refetchUnlistedSeriesWorks(ctx context.Context, tx *store.Tx, seriesID, sourceID int64, listed []int64, now time.Time) (int, error) {
	unlisted, err := tx.UnlistedSeriesWorks(ctx, seriesID, listed, now.Add(-store.UnlistedRefetchBackoff))
	if err != nil {
		return 0, err
	}
	for _, w := range unlisted {
		if _, _, err := enqueueWorkFetch(ctx, tx, w, sourceID, jobs.ClassMaintenance); err != nil {
			return 0, err
		}
	}
	return len(unlisted), nil
}
