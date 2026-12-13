package dto

// AO3LinkKind is what a pasted AO3 URL names (an enum): a source kind, or a chapter.
type AO3LinkKind string

// EnumValues lists every AO3LinkKind.
func (AO3LinkKind) EnumValues() []string {
	return []string{"tag", "user", "pseud", "user_bookmarks", "series", "collection", "work", "chapter"}
}

// AO3Link is where an AO3 URL opens in the mirror (QUERY /api/v1/ao3-links): the local IDs that
// exist for it, each omitted when nothing is stored. It holds only IDs and enums.
type AO3Link struct {
	Kind AO3LinkKind `json:"kind"`
	// WorkID is the stored work of a work or chapter URL.
	WorkID int64 `json:"work_id,omitzero"`
	// ChapterPosition is the stored chapter's 1-based position in WorkID, for a chapter URL.
	ChapterPosition int   `json:"chapter_position,omitzero"`
	TagID           int64 `json:"tag_id,omitzero"`
	SeriesID        int64 `json:"series_id,omitzero"`
	// CreatorID is the pseud of a pseud URL, or of a user URL the pseud named like the login.
	CreatorID    int64 `json:"creator_id,omitzero"`
	CollectionID int64 `json:"collection_id,omitzero"`
	// Mirrorable reports whether POST /api/v1/sources could add it: false only for a bare
	// /chapters/<id> whose chapter isn't stored (its work isn't known).
	Mirrorable bool `json:"mirrorable"`
}
