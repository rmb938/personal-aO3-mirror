package request

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/rmb938/personal-aO3-mirror/internal/ao3url"
	"github.com/rmb938/personal-aO3-mirror/internal/web/api/problem"
)

func TestAO3LinkQueryValid(t *testing.T) {
	for url, want := range map[string]ao3url.Link{
		"/tags/a/works":                       {Source: ao3url.Source{Kind: ao3url.KindTag, Target: "a"}},
		"https://archiveofourown.org/works/1": {Source: ao3url.Source{Kind: ao3url.KindWork, Target: "1"}},
		"/works/1/chapters/2":                 {Source: ao3url.Source{Kind: ao3url.KindWork, Target: "1"}, ChapterID: 2},
		"/chapters/5":                         {ChapterID: 5},
	} {
		q := AO3LinkQuery{URL: url}
		if assert.Empty(t, errorsOf(t, &q), url) {
			assert.Equal(t, want, q.Link(), url)
		}
	}
}

func TestAO3LinkQueryInvalid(t *testing.T) {
	long := "/tags/" + strings.Repeat("a", MaxSourceURLBytes) + "/works"
	for name, tc := range map[string]struct {
		url  string
		want string
	}{
		"no url":       {"", detailSourceURLLength.Message()},
		"long url":     {long, detailSourceURLLength.Message()},
		"control char": {"/tags/a\u0007b/works", problem.DetailText.Message()},
		"work search":  {"/works/search?q=x", urlHint(t, ao3url.ReasonWorkSearch)},
		"not ao3":      {"https://example.com/works/1", urlHint(t, ao3url.ReasonNotAO3)},
		"chapter zero": {"/chapters/0", urlHint(t, ao3url.ReasonUnsupportedSource)},
	} {
		q := AO3LinkQuery{URL: tc.url}
		assert.Equal(t, map[string]string{"/url": tc.want}, errorsOf(t, &q), name)
	}
}
