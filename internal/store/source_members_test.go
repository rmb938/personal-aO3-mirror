package store

import (
	"context"
	"slices"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/rmb938/personal-aO3-mirror/internal/model"
)

// seedMembers gives source a seven members, one of each kind the counts tell apart, and source b
// two of them; c has none.
func seedMembers(t *testing.T, s *testStore) (a, b, c int64) {
	t.Helper()
	ctx := context.Background()
	a = addSource(t, s, "Fixture Tag A", model.SourceActive, 0)
	b = addSource(t, s, "Fixture Tag B", model.SourceActive, 0)
	c = addSource(t, s, "Fixture Tag C", model.SourceActive, 0)
	for _, w := range []struct {
		id     int64
		origin model.Origin
		status model.WorkStatus
	}{
		{1, model.FromPage, model.StatusOK},
		{2, model.FromPage, model.StatusDeleted},
		{3, model.FromBlurb, model.StatusHidden},
		{4, model.FromBlurb, model.StatusRestricted},
		{5, model.FromPage, model.StatusUnrevealed},
		{6, model.FromPage, model.StatusOK},
		{7, model.FromBlurb, model.StatusOK},
	} {
		_, err := s.UpsertWork(ctx, fixtureWork(w.id), w.origin, 1)
		require.NoError(t, err)
		if w.status != model.StatusOK {
			require.NoError(t, s.SetWorkStatus(ctx, w.id, w.status))
		}
	}
	_, err := s.LinkSourceWorks(ctx, a, []int64{1, 2, 3, 4, 5, 6, 7})
	require.NoError(t, err)
	_, err = s.LinkSourceWorks(ctx, b, []int64{1, 2})
	require.NoError(t, err)
	_, err = s.meta.Exec(`UPDATE source_works SET missed_rescans = 1 WHERE source_id = ? AND work_id = 6`, a)
	require.NoError(t, err)
	return a, b, c
}

func TestSourceMemberCounts(t *testing.T) {
	s, _, _ := openTest(t)
	ctx := context.Background()
	a, b, c := seedMembers(t, s)
	type counts struct {
		member, fetched, mirrored int
		gone                      model.GoneWorks
		missed                    int
	}
	of := func(r model.Source) counts {
		return counts{r.MemberWorks, r.FetchedWorks, r.MirroredWorks, r.GoneWorks, r.MissedWorks}
	}
	want := map[int64]counts{
		// Fetched: 1, 2, 5, 6. Mirrored leaves out deleted 2; unrevealed 5 is still on AO3.
		a: {7, 4, 3, model.GoneWorks{Deleted: 1, Hidden: 1, Restricted: 1}, 1},
		b: {2, 2, 1, model.GoneWorks{Deleted: 1}, 0},
		c: {},
	}
	for id, w := range want {
		got, err := s.GetSource(ctx, id)
		require.NoError(t, err)
		require.Equal(t, w, of(got), "source %d", id)
		seen, fetched, err := s.SourceWorkCounts(ctx, id)
		require.NoError(t, err)
		require.Equal(t, []int{w.member, w.fetched}, []int{seen, fetched})
	}
	list, err := s.ListSources(ctx, 0, 10)
	require.NoError(t, err)
	require.Len(t, list, 3)
	for _, r := range list {
		require.Equal(t, want[r.ID], of(r), "listed source %d", r.ID)
	}
	page, err := s.ListSources(ctx, 1, 1)
	require.NoError(t, err)
	require.Len(t, page, 1)
	require.Equal(t, want[b], of(page[0]), "a page gets its own counts")
	row, err := s.GetSourceRow(ctx, a)
	require.NoError(t, err)
	require.Equal(t, counts{}, of(row), "GetSourceRow reads no counts")
}

func TestListSourceMembers(t *testing.T) {
	s, clk, _ := openTest(t)
	ctx := context.Background()
	a, b, c := seedMembers(t, s)
	ids := func(f model.SourceMemberFilter) []int64 {
		t.Helper()
		f.Limit = 10
		got, err := s.ListSourceMembers(ctx, f)
		require.NoError(t, err)
		n, err := s.CountSourceMembers(ctx, f)
		require.NoError(t, err)
		require.Len(t, got, n, "count agrees with an unpaged list")
		var out []int64
		for _, m := range got {
			out = append(out, m.WorkID)
		}
		return out
	}
	require.Equal(t, []int64{1, 2, 3, 4, 5, 6, 7}, ids(model.SourceMemberFilter{SourceID: a}))
	require.Equal(t, []int64{2, 3, 4}, ids(model.SourceMemberFilter{SourceID: a, Gone: true}))
	require.Equal(t, []int64{6}, ids(model.SourceMemberFilter{SourceID: a, Missed: true}))
	require.Empty(t, ids(model.SourceMemberFilter{SourceID: a, Gone: true, Missed: true}))
	require.Equal(t, []int64{1, 2}, ids(model.SourceMemberFilter{SourceID: b}))
	require.Equal(t, []int64{2}, ids(model.SourceMemberFilter{SourceID: b, Gone: true}))
	require.Empty(t, ids(model.SourceMemberFilter{SourceID: c}))

	page, err := s.ListSourceMembers(ctx, model.SourceMemberFilter{SourceID: a, Offset: 1, Limit: 2})
	require.NoError(t, err)
	require.Equal(t, []model.SourceMember{
		{WorkID: 2, Status: model.StatusDeleted, LastSeen: clk.t},
		{WorkID: 3, Status: model.StatusHidden, LastSeen: clk.t},
	}, normalize(page))
	missed, err := s.ListSourceMembers(ctx, model.SourceMemberFilter{SourceID: a, Missed: true, Limit: 1})
	require.NoError(t, err)
	require.Equal(t, []model.SourceMember{{WorkID: 6, Status: model.StatusOK, MissedRescans: 1, LastSeen: clk.t}},
		normalize(missed))

	_, err = s.ListSourceMembers(ctx, model.SourceMemberFilter{SourceID: a})
	require.ErrorContains(t, err, "bad page")
}

// normalize puts the members' times in UTC, as the test clock's.
func normalize(ms []model.SourceMember) []model.SourceMember {
	for i := range ms {
		ms[i].LastSeen = ms[i].LastSeen.UTC()
	}
	return ms
}

func TestGoneStatusesSQL(t *testing.T) {
	var quoted []string
	for _, st := range model.GoneStatuses() {
		quoted = append(quoted, "'"+string(st)+"'")
	}
	require.Equal(t, goneStatusesSQL, "("+strings.Join(quoted, ",")+")")
	for _, st := range model.GoneStatuses() {
		require.True(t, slices.Contains(model.WorkStatuses(), st), st)
	}
}

// A source's member page and its counts read the source's memberships by primary key, in work
// ID order, with no sort step and no scan of other sources' memberships.
func TestSourceMemberPlans(t *testing.T) {
	const byPK = "INDEX sqlite_autoindex_source_works_1 (source_id=?)" // source_works' primary key
	s, _, _ := openTest(t)
	for _, f := range []model.SourceMemberFilter{{SourceID: 1}, {SourceID: 1, Gone: true}, {SourceID: 1, Missed: true},
		{SourceID: 1, Gone: true, Missed: true}} {
		where, args := sourceMemberWhere(f)
		plan := explain(t, s, `SELECT sw.work_id FROM source_works sw JOIN works w ON w.id = sw.work_id`+where+
			` ORDER BY sw.work_id LIMIT 1 OFFSET 1`, args...)
		require.Contains(t, plan, byPK, "%+v: %s", f, plan)
		require.NotContains(t, plan, "TEMP B-TREE", "%+v: %s", f, plan)
		plan = explain(t, s, `SELECT COUNT(*) FROM source_works sw JOIN works w ON w.id = sw.work_id`+where, args...)
		require.Contains(t, plan, byPK, "%+v: %s", f, plan)
	}
	plan := explain(t, s, `SELECT sw.source_id, COUNT(*) FROM source_works sw JOIN works w ON w.id = sw.work_id
		WHERE sw.source_id IN (?,?) GROUP BY sw.source_id`, 1, 2)
	require.Contains(t, plan, byPK, plan)
	require.NotContains(t, plan, "TEMP B-TREE", plan)
}
