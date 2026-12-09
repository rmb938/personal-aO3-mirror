// The tag picker's search (docs/part4-ui.md Part 4b, "Tag picker"): which typed names it sends
// to QUERY /tags, and the order it offers the answers in. Pure functions, so they are
// unit-tested.

import type { TagListItem } from '#lib/api/api.gen.ts';

/** The picker searches once this many characters are typed. */
export const minPickerChars = 2;

/** The API's caps on a tag query's name (internal/web/api/request/tag_query.go). */
const maxNameRunes = 256;
const maxNameWords = 16;

/**
 * Why the API would refuse `name` as a tag search, or undefined when it would take it: at most
 * 256 characters, no control characters, and 1 to 16 words (split at Unicode spaces, as Go's
 * strings.Fields).
 */
export function tagNameProblem(name: string): string | undefined {
	// The API counts code points (Go runes), which is what spreading a string gives.
	// eslint-disable-next-line @typescript-eslint/no-misused-spread -- code points are meant, not graphemes
	if (!name.isWellFormed() || [...name].length > maxNameRunes || /\p{Cc}/u.test(name)) {
		return `A tag name to look for must be at most ${String(maxNameRunes)} characters, with no control characters.`;
	}
	const words = name.split(/\p{White_Space}+/u).filter((w) => w !== '');
	if (words.length === 0 || words.length > maxNameWords) {
		return `A tag name to look for must have 1 to ${String(maxNameWords)} words.`;
	}
	return undefined;
}

/**
 * The picker's suggestions: canonical tags first (the ones AO3's filters offer), then the rest,
 * each keeping the API's order (most used first), without the tags already chosen.
 */
export function pickerOrder(items: readonly TagListItem[], chosen: ReadonlySet<number>): TagListItem[] {
	const open = items.filter((t) => !chosen.has(t.id));
	return [...open.filter((t) => t.canonical === true), ...open.filter((t) => t.canonical !== true)];
}
