import { describe, expect, it } from 'vitest';

import { AO3LinkKind } from '#lib/api/api.gen.ts';

import { linkTarget } from './open.ts';

describe('linkTarget', () => {
	it('opens a stored work, or its chapter at its position', () => {
		expect(linkTarget({ kind: AO3LinkKind.work, work_id: 7, mirrorable: true })).toEqual({ page: 'work', id: 7 });
		expect(linkTarget({ kind: AO3LinkKind.chapter, work_id: 7, chapter_position: 3, mirrorable: true })).toEqual({
			page: 'chapter',
			id: 7,
			position: 3
		});
	});

	it("opens the work of a chapter that isn't stored", () => {
		expect(linkTarget({ kind: AO3LinkKind.chapter, work_id: 7, mirrorable: true })).toEqual({ page: 'work', id: 7 });
	});

	it('opens a stored tag, series, creator or collection', () => {
		expect(linkTarget({ kind: AO3LinkKind.tag, tag_id: 1, mirrorable: true })).toEqual({ page: 'tag', id: 1 });
		expect(linkTarget({ kind: AO3LinkKind.series, series_id: 2, mirrorable: true })).toEqual({ page: 'series', id: 2 });
		expect(linkTarget({ kind: AO3LinkKind.user, creator_id: 3, mirrorable: true })).toEqual({ page: 'creator', id: 3 });
		expect(linkTarget({ kind: AO3LinkKind.pseud, creator_id: 4, mirrorable: true })).toEqual({
			page: 'creator',
			id: 4
		});
		expect(linkTarget({ kind: AO3LinkKind.collection, collection_id: 5, mirrorable: true })).toEqual({
			page: 'collection',
			id: 5
		});
	});

	it("offers to mirror what isn't stored", () => {
		for (const kind of Object.values(AO3LinkKind).filter((k) => k !== AO3LinkKind.user_bookmarks)) {
			expect(linkTarget({ kind, mirrorable: true })).toEqual({ page: 'mirror', why: 'missing' });
		}
	});

	it('ignores IDs of another kind', () => {
		expect(linkTarget({ kind: AO3LinkKind.tag, creator_id: 3, mirrorable: true })).toEqual({
			page: 'mirror',
			why: 'missing'
		});
	});

	it('offers to mirror bookmarks, which have no page', () => {
		expect(linkTarget({ kind: AO3LinkKind.user_bookmarks, creator_id: 3, mirrorable: true })).toEqual({
			page: 'mirror',
			why: 'no-page'
		});
	});

	it("has nothing for a bare chapter link that isn't stored", () => {
		expect(linkTarget({ kind: AO3LinkKind.chapter, mirrorable: false })).toEqual({ page: 'none' });
	});
});
