import { describe, expect, it } from 'vitest';

import type { Series, WorkBlurb } from '#lib/api/api.gen.ts';

import { seriesSlots } from './series.ts';

const seriesId = 21;

function series(missing: number[]): Series {
	return {
		id: seriesId,
		title: 'Fixture Series',
		creators: [],
		words: 0,
		bookmarks: 0,
		complete: false,
		complete_locally: false,
		works_total: 6,
		works_mirrored: 2,
		missing_positions: missing,
		missing_work_ids: [],
		works_stored: 3,
		mirror_source_url: 'https://example.test/fixture'
	};
}

/** A listed work: fetched unless `blurbOnly`, at `position` in the series (and another). */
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
		series: [
			{ id: 99, title: 'Fixture Other Series', position: 7 },
			{ id: seriesId, title: 'Fixture Series', ...(position === undefined ? {} : { position }) }
		],
		...(blurbOnly ? {} : { last_fetched_at: '2025-01-01T00:00:00Z' })
	};
}

describe('seriesSlots', () => {
	it('puts fetched works and missing parts in part order, unnumbered works last', () => {
		// As listSeriesWorks lists them: by part number, unknown last.
		const blurbs = [
			blurb(101, 1),
			blurb(103, 3),
			blurb(105, 5, true),
			blurb(108, undefined),
			blurb(107, undefined, true)
		];
		expect(seriesSlots(series([2, 4, 5, 6]), blurbs)).toEqual([
			{ kind: 'work', position: 1, id: 101 },
			{ kind: 'missing', position: 2, work: undefined },
			{ kind: 'work', position: 3, id: 103 },
			{ kind: 'missing', position: 4, work: undefined },
			// A part known only from its blurb stands in for its part number, with its title.
			{ kind: 'missing', position: 5, work: { id: 105, title: 'Fixture Title 105' } },
			{ kind: 'missing', position: 6, work: undefined },
			{ kind: 'work', position: undefined, id: 108 },
			{ kind: 'missing', position: undefined, work: { id: 107, title: 'Fixture Title 107' } }
		]);
	});

	it('keeps works sharing a part number in the listing order, and each work once', () => {
		const blurbs = [blurb(202, 1), blurb(201, 1), blurb(202, 1)];
		expect(seriesSlots(series([]), blurbs).map((s) => (s.kind === 'work' ? s.id : undefined))).toEqual([202, 201]);
	});
});
