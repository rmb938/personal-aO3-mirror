package request

import (
	"github.com/rmb938/personal-aO3-mirror/internal/ao3url"
	"github.com/rmb938/personal-aO3-mirror/internal/web/api/problem"
)

// AO3LinkQuery is the body of QUERY /api/v1/ao3-links: an AO3 URL to open in the mirror. The url
// is free text (it holds tag, user and collection names), so the route needs the reveal
// parameter.
type AO3LinkQuery struct {
	// URL is any URL POST /api/v1/sources takes, or an AO3 chapter URL (/chapters/<id>).
	URL string `json:"url"`

	link ao3url.Link // parsed by Validate
}

// Validate records an invalid url as SourceAdd does, with the same details; a bare chapter
// URL is accepted here.
func (q *AO3LinkQuery) Validate(v *problem.Validation) {
	validateAO3URL(v, q.URL, func(raw string) error {
		var err error
		q.link, err = ao3url.ParseLink(raw)
		return err
	})
}

// Link is the parsed url, once Validate has passed.
func (q *AO3LinkQuery) Link() ao3url.Link { return q.link }
