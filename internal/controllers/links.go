package controllers

import (
	"context"
	"errors"
	"strconv"
	"strings"

	"github.com/rmb938/personal-aO3-mirror/internal/ao3url"
	"github.com/rmb938/personal-aO3-mirror/internal/store"
)

// LinkKindChapter is AO3Link.Kind for a chapter URL (/works/<id>/chapters/<id> or
// /chapters/<id>); every other link's Kind is its source's ao3url.Kind.
const LinkKindChapter = "chapter"

// AO3Link is where a pasted AO3 URL opens in the mirror: the local IDs that exist for it (0
// for none) and whether it could be added as a source. It holds only IDs, never names.
type AO3Link struct {
	Kind            string // an ao3url.Kind, or LinkKindChapter
	WorkID          int64  // a work or chapter URL whose work is stored
	ChapterPosition int    // a chapter URL whose chapter is stored (with WorkID)
	TagID           int64
	SeriesID        int64
	CreatorID       int64 // a pseud URL, or a user URL's default pseud (named like the login)
	CollectionID    int64
	// Mirrorable is false only for a bare /chapters/<id> whose chapter isn't stored: without
	// its work ID it can't be added as a source.
	Mirrorable bool
}

// ResolveAO3Link finds the local pages for l, in one read. Listing filters in l are ignored: the
// local page is the whole tag, creator or collection. A user's bookmarks have no local page.
func (c *Controllers) ResolveAO3Link(ctx context.Context, l ao3url.Link) (AO3Link, error) {
	return store.ReadValue(ctx, c.store, func(ctx context.Context, tx *store.ReadTx) (AO3Link, error) {
		r := AO3Link{Kind: string(l.Source.Kind), Mirrorable: true}
		if l.ChapterID > 0 {
			r.Kind = LinkKindChapter
		}
		target := l.Source.Target
		var err error
		switch l.Source.Kind {
		case "": // a bare /chapters/<id>
			r.WorkID, r.ChapterPosition, err = tx.ChapterByAO3ID(ctx, l.ChapterID)
			r.Mirrorable = r.WorkID != 0
		case ao3url.KindWork:
			err = resolveWork(ctx, tx, target, l.ChapterID, &r)
		case ao3url.KindSeries:
			r.SeriesID, err = existingID(ctx, target, tx.SeriesExists)
		case ao3url.KindTag:
			var t store.TagInfo
			t, err = tx.TagByName(ctx, target)
			if errors.Is(err, store.ErrNoTag) {
				err = nil
			}
			r.TagID = t.ID
		case ao3url.KindUser:
			r.CreatorID, err = tx.CreatorIDByName(ctx, target, target)
		case ao3url.KindPseud:
			login, pseud, _ := strings.Cut(target, "/")
			r.CreatorID, err = tx.CreatorIDByName(ctx, login, pseud)
		case ao3url.KindCollection:
			r.CollectionID, err = tx.CollectionIDByName(ctx, target)
		case ao3url.KindUserBookmarks:
			// No local page.
		}
		return r, err
	})
}

// resolveWork sets r's work, and its chapter's position when chapterID (> 0) is a stored
// chapter of that work.
func resolveWork(ctx context.Context, tx *store.ReadTx, target string, chapterID int64, r *AO3Link) error {
	id, err := existingID(ctx, target, tx.WorkExists)
	r.WorkID = id
	if err != nil || id == 0 || chapterID == 0 {
		return err
	}
	work, pos, err := tx.ChapterByAO3ID(ctx, chapterID)
	if work == id {
		r.ChapterPosition = pos
	}
	return err
}

// existingID parses target (an ao3url numeric target) and returns it if exists reports a row
// for it, else 0.
func existingID(ctx context.Context, target string, exists func(context.Context, int64) (bool, error)) (int64, error) {
	id, err := strconv.ParseInt(target, 10, 64)
	if err != nil || id < 1 {
		return 0, nil //nolint:nilerr // ao3url's numeric targets parse; a non-positive one is never stored
	}
	ok, err := exists(ctx, id)
	if !ok || err != nil {
		return 0, err
	}
	return id, nil
}
