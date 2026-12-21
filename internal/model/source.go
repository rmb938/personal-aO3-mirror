package model

import "time"

// SourceState values match the sources.state CHECK constraint.
type SourceState string

const (
	SourcePendingConfirm SourceState = "pending_confirm"
	SourceActive         SourceState = "active"
	SourcePaused         SourceState = "paused"
	SourceCancelled      SourceState = "cancelled"
	SourceDoneBackfill   SourceState = "done_backfill"
)

// SourceStates lists every SourceState.
func SourceStates() []SourceState {
	return []SourceState{SourcePendingConfirm, SourceActive, SourcePaused, SourceCancelled, SourceDoneBackfill}
}

// Source is one sources row. Target and FiltersJSON may hold tag/user names: never log them.
type Source struct {
	ID             int64
	Kind           string
	Target         string
	FiltersJSON    string
	Path           string
	State          SourceState
	BackfillOrder  string
	PollInterval   time.Duration
	Priority       int
	TotalWorks     int // -1 unknown
	EstRequests    int // -1 unknown
	BackfillCursor string
	CreatedAt      time.Time
	UpdatedAt      time.Time
	LastPollAt     time.Time
	NextPollAt     time.Time
	LastFullScanAt time.Time
	BackfillDoneAt time.Time
	LastError      string
	// The member counts, filled by the store's GetSource and ListSources only.
	MemberWorks  int // works linked via source_works
	FetchedWorks int // of those, fetched at least once (any status)
	// MirroredWorks are the members fetched at least once and still on AO3 (status not one of
	// GoneStatuses): what a source has of AO3's TotalWorks.
	MirroredWorks int
	GoneWorks     GoneWorks // members gone from AO3, fetched or not
	MissedWorks   int       // members finished rescans missed (missed_rescans > 0), not yet dropped
}

// GoneWorks counts a source's members gone from AO3, by status (GoneStatuses).
type GoneWorks struct {
	Deleted, Hidden, Restricted int
}

// SourceMember is one work's membership of a source (a source_works row with the work's status).
type SourceMember struct {
	WorkID        int64
	Status        WorkStatus
	MissedRescans int       // finished rescans in a row that did not list it
	LastSeen      time.Time // last listing sighting
}

// SourceMemberFilter selects a page of a source's members, by work ID. Gone and Missed narrow it
// to members gone from AO3 (GoneStatuses) and to members rescans missed; both must hold when both
// are set.
type SourceMemberFilter struct {
	SourceID     int64
	Gone, Missed bool
	Offset       int // rows to skip (≥ 0)
	Limit        int // max rows (≥ 1)
}
