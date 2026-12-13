package handlers

import (
	"net/http"

	"github.com/rmb938/personal-aO3-mirror/internal/web/api/convert"
	"github.com/rmb938/personal-aO3-mirror/internal/web/api/dto"
	"github.com/rmb938/personal-aO3-mirror/internal/web/api/problem"
	"github.com/rmb938/personal-aO3-mirror/internal/web/api/request"
	"github.com/rmb938/personal-aO3-mirror/internal/web/api/runtime"
)

// QueryAO3Link is QUERY /api/v1/ao3-links (body request.AO3LinkQuery): where a pasted AO3 URL
// opens in the mirror, as local IDs. The URL is free text (it holds tag, user and collection
// names), so it needs the reveal parameter; it is never logged.
func (a *Handlers) QueryAO3Link(r *http.Request) (any, error) {
	q, err := runtime.ParseParams(r)
	if err != nil {
		return nil, err
	}
	var req request.AO3LinkQuery
	if err := runtime.DecodeJSON(r, &req, &q.Validation); err != nil {
		return nil, err
	}
	if err := q.Err(); err != nil {
		return nil, err
	}
	if !runtime.Revealed(r) {
		return nil, problem.WithDetail(dto.TypeRevealRequired, runtime.DetailFreeText)
	}
	l, err := a.ctl.ResolveAO3Link(r.Context(), req.Link())
	if err != nil {
		return nil, err
	}
	return convert.AO3Link(l), nil
}
