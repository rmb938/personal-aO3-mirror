// Every stored work of a series (docs/part4-ui.md stage 13b): the series page and the series'
// EPUB both need the whole list, to put the parts in order and mark the ones the mirror lacks.

import { listSeriesWorks, type listSeriesWorksResponseError, type WorkBlurb } from '#lib/api/api.gen.ts';

/** The most `listSeriesWorks` lists on a page. */
const perPage = 100;

/** The series' works, or the first answer that wasn't a page of them. */
export type AllSeriesWorks = { ok: true; blurbs: WorkBlurb[] } | { ok: false; res: listSeriesWorksResponseError };

/** Every stored work of the series, in part order, as listSeriesWorks lists them. */
export async function allSeriesWorks(seriesId: number): Promise<AllSeriesWorks> {
	const blurbs: WorkBlurb[] = [];
	for (let page = 1; ; page++) {
		const res = await listSeriesWorks(seriesId, { page, per_page: perPage });
		if (res.status !== 200) {
			return { ok: false, res };
		}
		blurbs.push(...res.data.items);
		if (res.data.items.length < perPage || page * perPage >= res.data.total) {
			return { ok: true, blurbs };
		}
	}
}
