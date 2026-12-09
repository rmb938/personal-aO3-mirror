// How a series' page reads (docs/part4-ui.md stage 13b): its parts in order and its stats, as
// AO3's series page. Pure functions, so the wording and the order are unit-tested.

import type { Series, WorkBlurb } from '#lib/api/api.gen.ts';
import { seriesSlots } from '#lib/epub/series.ts';

/** One line of the series' parts. */
export type Part =
	/** A stored work: fetched, or known from a listing blurb only. */
	| { kind: 'work'; position: number | undefined; work: WorkBlurb }
	/** A part number the series has but no stored work does. */
	| { kind: 'gap'; position: number };

/**
 * The series' parts in reading order, as its EPUB has them: each stored work at its part number
 * (a blurb-only work too, since its blurb is there to show) and a gap for each missing part
 * number; parts without a number last.
 */
export function seriesParts(series: Series, blurbs: readonly WorkBlurb[]): Part[] {
	const byId = new Map(blurbs.map((b) => [b.id, b]));
	return seriesSlots(series, blurbs).flatMap((slot): Part[] => {
		const id = slot.kind === 'work' ? slot.id : slot.work?.id;
		const work = id === undefined ? undefined : byId.get(id);
		if (work !== undefined) {
			return [{ kind: 'work', position: slot.position, work }];
		}
		// A missing slot without a work always comes from a part number.
		return slot.position === undefined ? [] : [{ kind: 'gap', position: slot.position }];
	});
}

/** How much of the series is mirrored: "2 of 4 works", or "2 works" when AO3's count is unknown. */
export function mirroredCount(s: Pick<Series, 'works_mirrored' | 'works_total'>): string {
	if (s.works_total === null) {
		return s.works_mirrored === 1 ? '1 work' : `${String(s.works_mirrored)} works`;
	}
	return `${String(s.works_mirrored)} of ${String(s.works_total)} ${s.works_total === 1 ? 'work' : 'works'}`;
}

const count = new Intl.NumberFormat();

/**
 * The series' stats line, in AO3's order: words, works, complete and bookmarks, then how many of
 * its works are mirrored. AO3's counts only once its series page has been fetched (before then
 * they are 0, which would read as real).
 */
export function seriesStats(s: Series): [string, string][] {
	const out: [string, string][] = [];
	if (s.last_fetched_at !== undefined) {
		out.push(['Words', count.format(s.words)]);
		if (s.works_total !== null) {
			out.push(['Works', count.format(s.works_total)]);
		}
		out.push(['Complete', s.complete ? 'Yes' : 'No'], ['Bookmarks', count.format(s.bookmarks)]);
	}
	out.push(['Mirrored', mirroredCount(s)]);
	return out;
}
