package integration

import (
	"context"
	"log/slog"
	"net/http"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/rmb938/personal-aO3-mirror/internal/model"
	"github.com/rmb938/personal-aO3-mirror/internal/store"
	"github.com/rmb938/personal-aO3-mirror/internal/web/api/dto"
	"github.com/rmb938/personal-aO3-mirror/internal/web/api/route"
	"github.com/rmb938/personal-aO3-mirror/internal/web/api/runtime"
	"github.com/rmb938/personal-aO3-mirror/internal/web/api/testutil"
)

// membersAPI is the seeded API with seedWork (hidden on AO3) and seedFetchedWork (missed by one
// rescan) members of seedTagSource.
func membersAPI(t *testing.T) http.Handler {
	t.Helper()
	members := func(ctx context.Context, tx *store.Tx) error {
		if _, err := tx.LinkSourceWorks(ctx, seedTagSource, []int64{seedWork, seedFetchedWork}); err != nil {
			return err
		}
		if err := tx.SetWorkStatus(ctx, seedWork, model.StatusHidden); err != nil {
			return err
		}
		_, _, err := tx.RecordMissedRescan(ctx, seedTagSource, seedTime.Add(time.Second))
		return err
	}
	a, _ := testutil.NewAPI(t, testOptions, func(t *testing.T, opts runtime.Options, log *slog.Logger) (*runtime.API, error) {
		t.Helper()
		return newAPI(t, opts, log, newTestControllers(t, log, members))
	}, nil)
	return signedIn(t, a)
}

func TestSourceMembershipCounts(t *testing.T) {
	h := membersAPI(t)
	s := getJSON[dto.Source](t, h, route.Path(route.Source, seedTagSource))
	assert.Equal(t, 2, s.MemberWorks)
	assert.Equal(t, 1, s.FetchedWorks)
	assert.Equal(t, 1, s.MirroredWorks)
	assert.Equal(t, dto.GoneWorks{Hidden: 1}, s.GoneWorks)
	assert.Equal(t, 1, s.MissedWorks)
	l := getJSON[dto.List[dto.Source]](t, h, route.Sources)
	assert.Equal(t, s.GoneWorks, l.Items[0].GoneWorks)
	assert.Equal(t, s.MissedWorks, l.Items[0].MissedWorks)
	empty := getJSON[dto.Source](t, h, route.Path(route.Source, seedSeriesSource))
	assert.Equal(t, dto.GoneWorks{}, empty.GoneWorks)
	assert.Contains(t, testutil.Get(t, h, route.Path(route.Source, seedSeriesSource)).Body.String(),
		`"gone_works":{"deleted":0,"hidden":0,"restricted":0}`, "zero counts are sent")
}

func TestListSourceMembers(t *testing.T) {
	h := membersAPI(t)
	path := route.Path(route.SourceMembers, seedTagSource)

	l := getJSON[dto.List[dto.SourceMember]](t, h, path)
	assert.Equal(t, 2, l.Total)
	assert.Equal(t, []dto.SourceMember{
		{WorkID: seedWork, Status: "hidden", LastSeenAt: seedTime},
		{WorkID: seedFetchedWork, Status: "ok", MissedRescans: 1, LastSeenAt: seedTime},
	}, l.Items)

	for target, want := range map[string][]int64{
		path + "?membership=gone":                         {seedWork},
		path + "?membership=missed":                       {seedFetchedWork},
		path + "?page=2&per_page=1":                       {seedFetchedWork},
		route.Path(route.SourceMembers, seedSeriesSource): {},
	} {
		l := getJSON[dto.List[dto.SourceMember]](t, h, target)
		ids := []int64{}
		for _, m := range l.Items {
			ids = append(ids, m.WorkID)
		}
		assert.Equal(t, want, ids, target)
	}
	assert.Equal(t, 2, getJSON[dto.List[dto.SourceMember]](t, h, path+"?page=2&per_page=1").Total, "total counts every page")

	w := testutil.Get(t, h, route.Path(route.SourceMembers, 99))
	require.Equal(t, http.StatusNotFound, w.Code)
	assert.Equal(t, runtime.DetailNoSource.Message(), testutil.DecodeProblem(t, w).Detail)
	for target, field := range map[string]dto.ParamName{
		path + "?membership=bogus":  dto.ParamMembership,
		path + "?per_page=0":        dto.ParamPerPage,
		path + "?state=failed":      dto.ParamState,
		"/api/v1/sources/0/members": dto.ParamID,
	} {
		testutil.RequireParamProblem(t, testutil.Get(t, h, target), field, target)
	}
}
