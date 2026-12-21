package convert

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"

	"github.com/rmb938/personal-aO3-mirror/internal/model"
	"github.com/rmb938/personal-aO3-mirror/internal/web/api/dto"
)

func TestSourceMember(t *testing.T) {
	seen := time.Date(2026, 1, 2, 3, 4, 5, 0, time.FixedZone("x", 3600))
	got := SourceMember(model.SourceMember{WorkID: 7, Status: model.StatusDeleted, MissedRescans: 2, LastSeen: seen})
	assert.Equal(t, dto.SourceMember{WorkID: 7, Status: "deleted", MissedRescans: 2, LastSeenAt: seen.UTC()}, got)
	assert.Equal(t, time.UTC, got.LastSeenAt.Location())
}

func TestSourceMemberList(t *testing.T) {
	got := SourceMemberList([]model.SourceMember{{WorkID: 1, Status: model.StatusOK}}, 3, 2, 1)
	assert.Equal(t, dto.List[dto.SourceMember]{Items: []dto.SourceMember{{WorkID: 1, Status: "ok"}}, Page: 2, PerPage: 1,
		Total: 3}, got)
	assert.Equal(t, dto.List[dto.SourceMember]{Page: 1, PerPage: 20}, SourceMemberList(nil, 0, 1, 20), "empty page: nil items")
}
