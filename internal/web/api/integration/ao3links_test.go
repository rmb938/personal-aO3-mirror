package integration

import (
	"encoding/json"
	"net/http"
	"strconv"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/rmb938/personal-aO3-mirror/internal/ao3url"
	"github.com/rmb938/personal-aO3-mirror/internal/web/api/dto"
	"github.com/rmb938/personal-aO3-mirror/internal/web/api/route"
	"github.com/rmb938/personal-aO3-mirror/internal/web/api/runtime"
	"github.com/rmb938/personal-aO3-mirror/internal/web/api/testutil"
)

// linkBody is an ao3-links body for url.
func linkBody(t *testing.T, url string) string {
	t.Helper()
	b, err := json.Marshal(map[string]string{"url": url})
	require.NoError(t, err)
	return string(b)
}

func TestQueryAO3Link(t *testing.T) {
	a, logs := testutil.NewAPI(t, testOptions, testNew, nil)
	h := signedIn(t, a)
	const ao3 = "https://archiveofourown.org"
	id := func(n int64) string { return strconv.FormatInt(n, 10) }

	// Hashed: refused after validation, as any free-text member.
	w := queryJSON(t, h, route.AO3Links, linkBody(t, ao3+"/works/"+id(seedFetchedWork)))
	require.Equal(t, http.StatusBadRequest, w.Code)
	assert.Equal(t, runtime.ContentTypeJSON, w.Header().Get(runtime.HeaderAcceptQuery), "QUERY advertised")
	p := testutil.DecodeProblem(t, w)
	assert.Equal(t, dto.TypeRevealRequired, p.Type)
	assert.Equal(t, runtime.DetailFreeText.Message(), p.Detail)

	target := route.AO3Links + revealQuery
	for url, want := range map[string]dto.AO3Link{
		ao3 + "/works/" + id(seedFetchedWork):                  {Kind: "work", WorkID: seedFetchedWork, Mirrorable: true},
		ao3 + "/works/" + id(seedWork) + "?view_adult=true":    {Kind: "work", WorkID: seedWork, Mirrorable: true},
		ao3 + "/works/" + id(seedSeriesOther):                  {Kind: "work", Mirrorable: true},
		ao3 + "/works/" + id(seedFetchedWork) + "/chapters/92": {Kind: "chapter", WorkID: seedFetchedWork, ChapterPosition: 2, Mirrorable: true},
		"/chapters/91":              {Kind: "chapter", WorkID: seedFetchedWork, ChapterPosition: 1, Mirrorable: true},
		"/chapters/93":              {Kind: "chapter"},
		"/series/" + id(seedSeries): {Kind: "series", SeriesID: seedSeries, Mirrorable: true},
		"/tags/" + ao3url.TagParam(sentinel+"fandom") + "/works?work_search%5Bcomplete%5D=T": {Kind: "tag", TagID: seedTag, Mirrorable: true},
		"/users/" + sentinel + "user/pseuds/" + sentinel + "pseud":                           {Kind: "pseud", CreatorID: seedCreator, Mirrorable: true},
		// A user URL opens the pseud named like the login; the seeded creator's differs.
		"/users/" + sentinel + "user":           {Kind: "user", Mirrorable: true},
		"/users/" + sentinel + "user/bookmarks": {Kind: "user_bookmarks", Mirrorable: true},
		"/collections/" + sentinel + "collname": {Kind: "collection", CollectionID: seedCollection, Mirrorable: true},
	} {
		w := queryJSON(t, h, target, linkBody(t, url))
		require.Equal(t, http.StatusOK, w.Code, url+": "+w.Body.String())
		assert.Equal(t, "revealed", w.Header().Get(runtime.HeaderFanwork))
		var got dto.AO3Link
		require.NoError(t, json.Unmarshal(w.Body.Bytes(), &got))
		assert.Equal(t, want, got, url)
	}

	// The source add's refusals, with its details; a bare chapter is accepted above.
	for url, reason := range map[string]ao3url.Reason{
		"https://example.com/works/1": ao3url.ReasonNotAO3,
		ao3 + "/works/search?q=x":     ao3url.ReasonWorkSearch,
	} {
		w := queryJSON(t, h, target, linkBody(t, url))
		assert.Equal(t, map[string]string{"/url": reason.Hint()}, problemPointers(t, w, url))
	}
	assert.NotContains(t, logs.String(), sentinel, "the url is never logged")
}

// The route shares the search budget.
func TestQueryAO3LinkSearchLimit(t *testing.T) {
	a, _ := testutil.NewAPI(t, testOptions, testNew, func(o *runtime.Options) { o.SearchPerMin = 1 })
	h := signedIn(t, a)
	require.Equal(t, http.StatusOK, queryJSON(t, h, route.Tags, `{}`).Code)
	w := queryJSON(t, h, route.AO3Links+revealQuery, linkBody(t, "/works/1"))
	require.Equal(t, http.StatusTooManyRequests, w.Code)
	assert.Equal(t, dto.TypeRateLimited, testutil.DecodeProblem(t, w).Type)
}
