package store

import (
	"context"
	"database/sql"
	"errors"
)

// Lookups by AO3's own names and IDs, for opening a pasted AO3 link at its local page. Each
// returns 0 (not an error) when nothing is stored. Their arguments are logins, pseuds and
// collection names (fanwork content): never log them.

// The lookups' queries; TestLinkLookupPlans checks each reads one row by index.
const (
	creatorByNameQuery    = `SELECT id FROM creators WHERE user_login = ? AND pseud = ?`
	collectionByNameQuery = `SELECT id FROM collections WHERE name = ?`
	chapterByAO3IDQuery   = `SELECT work_id, position FROM chapters
		WHERE chapter_id = ? AND chapter_id > 0 ORDER BY work_id, position LIMIT 1`
)

// CreatorIDByName returns the stored creator with exactly this login and pseud, as AO3's
// /users/{login}/pseuds/{pseud}, or 0. It reads the creators (user_login, pseud) unique index.
func (s *ReadTx) CreatorIDByName(ctx context.Context, login, pseud string) (int64, error) {
	return s.idOrZero(ctx, creatorByNameQuery, login, pseud)
}

// CollectionIDByName returns the stored collection with exactly this name, as AO3's
// /collections/{name}, or 0. It reads the collections name unique index.
func (s *ReadTx) CollectionIDByName(ctx context.Context, name string) (int64, error) {
	return s.idOrZero(ctx, collectionByNameQuery, name)
}

// SeriesExists reports whether a series row exists.
func (s *ReadTx) SeriesExists(ctx context.Context, id int64) (bool, error) {
	n, err := s.idOrZero(ctx, `SELECT id FROM series WHERE id = ?`, id)
	return n != 0, err
}

// ChapterByAO3ID returns the work and 1-based position of the stored chapter with AO3 chapter
// ID chapterID (> 0), or zeros. It reads the chapters_chapter_id index (meta migration 0013).
func (s *ReadTx) ChapterByAO3ID(ctx context.Context, chapterID int64) (workID int64, position int, err error) {
	err = s.meta.QueryRowContext(ctx, chapterByAO3IDQuery, chapterID).Scan(&workID, &position)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, 0, nil
	}
	return workID, position, err
}

// idOrZero runs q (selecting one id) and returns its first row's id, or 0 for none.
func (s *ReadTx) idOrZero(ctx context.Context, q string, args ...any) (int64, error) {
	var id int64
	err := s.meta.QueryRowContext(ctx, q, args...).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, nil
	}
	return id, err
}
