import { describe, expect, it } from 'vitest';

import type { Series, WorkBlurb } from '#lib/api/api.gen.ts';

import { mirroredCount, seriesParts, seriesStats } from './parts.ts';

const seriesId = 21;

const fetchedSeries: Series = {
	id: seriesId,
	title: 'Fixture Series',
	creators: [],
	words: 12_345,
	bookmarks: 3,
	complete: false,
	complete_locally: false,
	works_total: 6,
	works_mirrored: 2,
	missing_positions: [],
	missing_work_ids: [],
	works_stored: 3,
	mirror_source_url: 'https://example.test/fixture',
	last_fetched_at: '2025-01-01T00:00:00Z'
};

/** A listed work: fetched unless `blurbOnly`, at `position` in the series. */
function blurb(id: number, position: number | undefined, blurbOnly = false): WorkBlurb {
	return {
		id,
		status: 'ok',
		title: `Fixture Title ${String(id)}`,
		creators: [],
		anonymous: false,
		restricted: false,
		words: 1,
		chapters_posted: 1,
		complete: true,
		stats: { kudos: 0, hits: 0, comments: 0, bookmarks: 0 },
		tags: [],
		series: [{ id: seriesId, title: 'Fixture Series', ...(position === undefined ? {} : { position }) }],
		...(blurbOnly ? {} : { last_fetched_at: '2025-01-01T00:00:00Z' })
	};
}

describe('seriesParts', () => {
	it('puts every stored work and each missing part in part order, unnumbered works last', () => {
		const one = blurb(101, 1);
		const blurbOnly = blurb(103, 3, true);
		const unnumbered = blurb(108, undefined);
		const parts = seriesParts({ ...fetchedSeries, missing_positions: [2, 4] }, [one, blurbOnly, unnumbered]);
		expect(parts).toEqual([
			{ kind: 'work', position: 1, work: one },
			{ kind: 'gap', position: 2 },
			// A work known only from its blurb still shows its blurb.
			{ kind: 'work', position: 3, work: blurbOnly },
			{ kind: 'gap', position: 4 },
			{ kind: 'work', position: undefined, work: unnumbered }
		]);
	});

	it('lists a work once when the listing repeats it', () => {
		const one = blurb(101, 1);
		expect(seriesParts(fetchedSeries, [one, one])).toEqual([{ kind: 'work', position: 1, work: one }]);
	});
});

describe('mirroredCount', () => {
	it("counts against AO3's total when it is known", () => {
		expect(mirroredCount({ works_mirrored: 2, works_total: 6 })).toBe('2 of 6 works');
		expect(mirroredCount({ works_mirrored: 1, works_total: 1 })).toBe('1 of 1 work');
		expect(mirroredCount({ works_mirrored: 1, works_total: null })).toBe('1 work');
		expect(mirroredCount({ works_mirrored: 0, works_total: null })).toBe('0 works');
	});
});

describe('seriesStats', () => {
	it("shows AO3's counts, then how much is mirrored", () => {
		expect(seriesStats(fetchedSeries)).toEqual([
			['Words', '12,345'],
			['Works', '6'],
			['Complete', 'No'],
			['Bookmarks', '3'],
			['Mirrored', '2 of 6 works']
		]);
		expect(seriesStats({ ...fetchedSeries, complete: true })).toContainEqual(['Complete', 'Yes']);
	});

	it("leaves out AO3's counts for a series whose page was never fetched", () => {
		const neverFetched: Series = { ...fetchedSeries, works_total: null, words: 0, bookmarks: 0 };
		delete neverFetched.last_fetched_at;
		expect(seriesStats(neverFetched)).toEqual([['Mirrored', '2 works']]);
	});
});
