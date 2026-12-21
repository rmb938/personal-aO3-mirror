package convert

import (
	"github.com/rmb938/personal-aO3-mirror/internal/model"
	"github.com/rmb938/personal-aO3-mirror/internal/web/api/dto"
)

// SourceMemberList is one page of a source's members.
func SourceMemberList(items []model.SourceMember, total, page, perPage int) dto.List[dto.SourceMember] {
	return list(items, SourceMember, total, page, perPage)
}

// SourceMember maps one membership.
func SourceMember(m model.SourceMember) dto.SourceMember {
	return dto.SourceMember{
		WorkID:        m.WorkID,
		Status:        dto.WorkStatus(m.Status),
		MissedRescans: m.MissedRescans,
		LastSeenAt:    utc(m.LastSeen),
	}
}
