package convert

import (
	"github.com/rmb938/personal-aO3-mirror/internal/controllers"
	"github.com/rmb938/personal-aO3-mirror/internal/web/api/dto"
)

// AO3Link maps where an AO3 URL opens in the mirror.
func AO3Link(l controllers.AO3Link) dto.AO3Link {
	return dto.AO3Link{Kind: dto.AO3LinkKind(l.Kind), WorkID: l.WorkID, ChapterPosition: l.ChapterPosition,
		TagID: l.TagID, SeriesID: l.SeriesID, CreatorID: l.CreatorID, CollectionID: l.CollectionID,
		Mirrorable: l.Mirrorable}
}
