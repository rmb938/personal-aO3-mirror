package convert

import (
	"slices"
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/rmb938/personal-aO3-mirror/internal/ao3url"
	"github.com/rmb938/personal-aO3-mirror/internal/controllers"
	"github.com/rmb938/personal-aO3-mirror/internal/web/api/dto"
)

func TestAO3Link(t *testing.T) {
	assert.Equal(t, dto.AO3Link{Kind: "chapter", WorkID: 1, ChapterPosition: 2, TagID: 3, SeriesID: 4,
		CreatorID: 5, CollectionID: 6, Mirrorable: true},
		AO3Link(controllers.AO3Link{Kind: controllers.LinkKindChapter, WorkID: 1, ChapterPosition: 2, TagID: 3,
			SeriesID: 4, CreatorID: 5, CollectionID: 6, Mirrorable: true}))
}

// Every kind ResolveAO3Link returns is an AO3LinkKind (else the enforcer refuses the response).
func TestAO3LinkKinds(t *testing.T) {
	want := []string{controllers.LinkKindChapter}
	for _, k := range ao3url.Kinds() {
		want = append(want, string(k))
	}
	got := dto.AO3LinkKind("").EnumValues()
	slices.Sort(want)
	slices.Sort(got)
	assert.Equal(t, want, got)
}
