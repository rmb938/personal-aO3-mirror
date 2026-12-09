// Which parts a series' EPUB has, in order (docs/part4-ui.md stage 10b-b). Pure, so it is
// unit-tested: the download fetches the works this names, then builds the book.

import type { Series, WorkBlurb } from '#lib/api/api.gen.ts';

/** A part of the series' book, before its text is fetched. */
export type Slot =
	/** A work the mirror has fetched: its text goes in (or a placeholder, if it has none). */
	| { kind: 'work'; position: number | undefined; id: number }
	/**
	 * A part the mirror lacks: a part number no fetched work has, or a work known only from a
	 * listing blurb. `work` is that blurb's work, when there is one.
	 */
	| { kind: 'missing'; position: number | undefined; work: { id: number; title: string } | undefined };

/** The work's part number in the series, when known. */
export function partNumber(blurb: WorkBlurb, seriesId: number): number | undefined {
	return blurb.series.find((s) => s.id === seriesId)?.position;
}

/**
 * The series' parts in reading order: each stored work (`blurbs`, as listSeriesWorks lists them)
 * at its part number, and a missing part for each of the series' `missing_positions` that no
 * blurb fills; parts without a number last, in the listing's order.
 */
export function seriesSlots(series: Series, blurbs: readonly WorkBlurb[]): Slot[] {
	const slots: Slot[] = [];
	const seen = new Set<number>();
	for (const b of blurbs) {
		if (seen.has(b.id)) {
			continue; // listed twice, when the series changed between pages
		}
		seen.add(b.id);
		const position = partNumber(b, series.id);
		slots.push(
			b.last_fetched_at === undefined
				? { kind: 'missing', position, work: { id: b.id, title: b.title } }
				: { kind: 'work', position, id: b.id }
		);
	}
	const filled = new Set(slots.map((s) => s.position));
	for (const position of series.missing_positions) {
		if (!filled.has(position)) {
			slots.push({ kind: 'missing', position, work: undefined });
		}
	}
	// A stable sort: works sharing a part number keep the listing's order.
	const key = (s: Slot) => s.position ?? Number.MAX_SAFE_INTEGER;
	return slots.toSorted((a, b) => key(a) - key(b));
}
