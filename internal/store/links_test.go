package store

import (
	"context"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/rmb938/personal-aO3-mirror/internal/model"
)

// seedLinks stores work 1 (two chapters with AO3 IDs 501 and 502, in series 77 and
// fixture_coll) and work 2 (one chapter with no known ID), by fixture_author/fixture_pseud.
func seedLinks(t *testing.T) *testStore {
	t.Helper()
	s, _, _ := openTest(t)
	ctx := context.Background()
	w := fixtureWork(1)
	w.Collections = []model.Collection{{Name: "fixture_coll", Title: "Fixture Collection"}}
	w.Chapters = []model.Chapter{{ID: 501, Position: 1, BodyHTML: "<p>lorem</p>"}, {ID: 502, Position: 2, BodyHTML: "<p>ipsum</p>"}}
	_, err := s.UpsertWork(ctx, w, model.FromPage, 1)
	require.NoError(t, err)
	w = fixtureWork(2)
	w.Series = nil
	w.Chapters = []model.Chapter{{Position: 1, BodyHTML: "<p>lorem</p>"}}
	_, err = s.UpsertWork(ctx, w, model.FromPage, 1)
	require.NoError(t, err)
	require.NoError(t, s.UpsertSeries(ctx, model.Series{ID: 77, Title: "Fixture Series"}))
	return s
}

func TestLinkLookups(t *testing.T) {
	s := seedLinks(t)
	ctx := context.Background()

	id, err := s.CreatorIDByName(ctx, "fixture_author", "fixture_pseud")
	require.NoError(t, err)
	want, err := s.idOrZero(ctx, `SELECT id FROM creators WHERE pseud = 'fixture_pseud'`)
	require.NoError(t, err)
	require.NotZero(t, want)
	require.Equal(t, want, id)
	for _, n := range [][2]string{{"fixture_author", "fixture_author"}, {"fixture_pseud", "fixture_author"}, {"FIXTURE_AUTHOR", "fixture_pseud"}} {
		id, err := s.CreatorIDByName(ctx, n[0], n[1])
		require.NoError(t, err)
		require.Zero(t, id, "%v", n)
	}

	id, err = s.CollectionIDByName(ctx, "fixture_coll")
	require.NoError(t, err)
	require.NotZero(t, id)
	id, err = s.CollectionIDByName(ctx, "fixture_other")
	require.NoError(t, err)
	require.Zero(t, id)

	ok, err := s.SeriesExists(ctx, 77)
	require.NoError(t, err)
	require.True(t, ok)
	ok, err = s.SeriesExists(ctx, 78)
	require.NoError(t, err)
	require.False(t, ok)

	work, pos, err := s.ChapterByAO3ID(ctx, 502)
	require.NoError(t, err)
	require.Equal(t, int64(1), work)
	require.Equal(t, 2, pos)
	for _, c := range []int64{503, 0} {
		work, pos, err := s.ChapterByAO3ID(ctx, c)
		require.NoError(t, err)
		require.Zero(t, work, "chapter %d", c)
		require.Zero(t, pos, "chapter %d", c)
	}
}

// Each lookup reads one row by index, never scanning its table.
func TestLinkLookupPlans(t *testing.T) {
	s := seedLinks(t)
	for q, index := range map[string]string{
		creatorByNameQuery:    "sqlite_autoindex_creators_1",
		collectionByNameQuery: "sqlite_autoindex_collections_1",
		chapterByAO3IDQuery:   "chapters_chapter_id",
	} {
		args := []any{1, 1}[:strings.Count(q, "?")]
		plan := explain(t, s, q, args...)
		require.Contains(t, plan, "INDEX "+index+" (", "%s: %s", q, plan)
		require.NotContains(t, plan, "SCAN", "%s: %s", q, plan)
	}
}
