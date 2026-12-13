// Opening a pasted AO3 link (docs/part4-ui.md stage 16d): where the API's answer
// (`QUERY /ao3-links`) leads. Pure, so it is unit-tested; the box resolves the paths.

import { type AO3Link, AO3LinkKind } from '#lib/api/api.gen.ts';

/** The local page a link opens, by route. */
export type LocalPage =
	| { page: 'work'; id: number }
	| { page: 'chapter'; id: number; position: number }
	| { page: 'tag'; id: number }
	| { page: 'series'; id: number }
	| { page: 'creator'; id: number }
	| { page: 'collection'; id: number };

/**
 * Where a link leads: its local page; else an offer to mirror it (`missing`: nothing of it is
 * stored; `no-page`: a user's bookmarks, which have no page of their own); else nothing, for a
 * bare chapter link whose chapter isn't stored (it can't be mirrored without its work).
 */
export type LinkTarget = LocalPage | { page: 'mirror'; why: 'missing' | 'no-page' } | { page: 'none' };

/** Where `link` leads. A chapter whose position isn't known opens its work (a stale link). */
export function linkTarget(link: AO3Link): LinkTarget {
	const local = localPage(link);
	if (local !== undefined) {
		return local;
	}
	if (!link.mirrorable) {
		return { page: 'none' };
	}
	return { page: 'mirror', why: link.kind === AO3LinkKind.user_bookmarks ? 'no-page' : 'missing' };
}

function localPage(link: AO3Link): LocalPage | undefined {
	switch (link.kind) {
		case AO3LinkKind.work:
		case AO3LinkKind.chapter:
			if (link.work_id === undefined) {
				return undefined;
			}
			return link.chapter_position === undefined
				? { page: 'work', id: link.work_id }
				: { page: 'chapter', id: link.work_id, position: link.chapter_position };
		case AO3LinkKind.tag:
			return link.tag_id === undefined ? undefined : { page: 'tag', id: link.tag_id };
		case AO3LinkKind.series:
			return link.series_id === undefined ? undefined : { page: 'series', id: link.series_id };
		case AO3LinkKind.user:
		case AO3LinkKind.pseud:
			return link.creator_id === undefined ? undefined : { page: 'creator', id: link.creator_id };
		case AO3LinkKind.collection:
			return link.collection_id === undefined ? undefined : { page: 'collection', id: link.collection_id };
		case AO3LinkKind.user_bookmarks:
			return undefined;
	}
}
