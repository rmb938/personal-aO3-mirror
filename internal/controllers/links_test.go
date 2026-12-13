package controllers

import (
	"context"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/rmb938/personal-aO3-mirror/internal/ao3url"
	"github.com/rmb938/personal-aO3-mirror/internal/model"
	"github.com/rmb938/personal-aO3-mirror/internal/store"
)

func TestResolveAO3Link(t *testing.T) {
	e := newEnv(t, 0)
	ctx := context.Background()
	require.NoError(t, e.st.InTx(ctx, func(ctx context.Context, tx *store.Tx) error {
		for _, w := range []model.Work{
			{ID: 1, Title: "Fixture Title", Revised: "2026-11-01",
				Creators:    []model.Creator{{User: "fixture_author", Pseud: "fixture_author"}, {User: "fixture_author", Pseud: "fixture_pseud"}},
				Tags:        []model.Tag{{Type: model.TagFandom, Name: "Fixture Fandom"}},
				Collections: []model.Collection{{Name: "fixture_coll", Title: "Fixture Collection"}},
				Chapters:    []model.Chapter{{ID: 501, Position: 1, BodyHTML: "<p>lorem</p>"}, {ID: 502, Position: 2, BodyHTML: "<p>ipsum</p>"}}},
			{ID: 2, Title: "Fixture Title", Revised: "2026-11-02",
				Chapters: []model.Chapter{{ID: 601, Position: 1, BodyHTML: "<p>lorem</p>"}}},
		} {
			if _, err := tx.UpsertWork(ctx, w, model.FromPage, 1); err != nil {
				return err
			}
		}
		return tx.UpsertSeries(ctx, model.Series{ID: 77, Title: "Fixture Series"})
	}))
	ids := map[string]int64{}
	page, _, err := e.svc.ListCreators(ctx, model.CreatorFilter{Limit: store.MaxCreatorPage})
	require.NoError(t, err)
	for _, r := range page {
		ids[r.Pseud] = r.ID
	}
	tag, err := e.svc.GetTagByName(ctx, "Fixture Fandom")
	require.NoError(t, err)
	wv, err := e.svc.GetWork(ctx, 1)
	require.NoError(t, err)
	require.Len(t, wv.Collections, 1)
	coll := wv.Collections[0].ID

	for _, tc := range []struct {
		url  string
		want AO3Link
	}{
		{"/works/1", AO3Link{Kind: "work", WorkID: 1, Mirrorable: true}},
		{"/works/3", AO3Link{Kind: "work", Mirrorable: true}},
		{"/works/1/chapters/502", AO3Link{Kind: LinkKindChapter, WorkID: 1, ChapterPosition: 2, Mirrorable: true}},
		// A chapter of another work, or an unknown one, opens the work.
		{"/works/1/chapters/601", AO3Link{Kind: LinkKindChapter, WorkID: 1, Mirrorable: true}},
		{"/works/1/chapters/999", AO3Link{Kind: LinkKindChapter, WorkID: 1, Mirrorable: true}},
		{"/works/3/chapters/502", AO3Link{Kind: LinkKindChapter, Mirrorable: true}},
		{"/chapters/601", AO3Link{Kind: LinkKindChapter, WorkID: 2, ChapterPosition: 1, Mirrorable: true}},
		{"/chapters/999", AO3Link{Kind: LinkKindChapter}},
		{"/series/77", AO3Link{Kind: "series", SeriesID: 77, Mirrorable: true}},
		{"/series/78", AO3Link{Kind: "series", Mirrorable: true}},
		{"/tags/fixture%20fandom/works?work_search%5Bcomplete%5D=T", AO3Link{Kind: "tag", TagID: tag.Tag.ID, Mirrorable: true}},
		{"/tags/Fixture%20Other", AO3Link{Kind: "tag", Mirrorable: true}},
		{"/users/fixture_author", AO3Link{Kind: "user", CreatorID: ids["fixture_author"], Mirrorable: true}},
		{"/users/fixture_author/pseuds/fixture_pseud/works", AO3Link{Kind: "pseud", CreatorID: ids["fixture_pseud"], Mirrorable: true}},
		{"/users/fixture_other", AO3Link{Kind: "user", Mirrorable: true}},
		{"/users/fixture_author/bookmarks", AO3Link{Kind: "user_bookmarks", Mirrorable: true}},
		{"/collections/fixture_coll", AO3Link{Kind: "collection", CollectionID: coll, Mirrorable: true}},
		{"/collections/fixture_other/works", AO3Link{Kind: "collection", Mirrorable: true}},
	} {
		l, err := ao3url.ParseLink(tc.url)
		require.NoError(t, err, tc.url)
		got, err := e.svc.ResolveAO3Link(ctx, l)
		require.NoError(t, err, tc.url)
		assert.Equal(t, tc.want, got, tc.url)
	}
}
