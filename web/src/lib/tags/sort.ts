// A tag listing's sort in the URL (docs/part4-ui.md stage 13e): `?sort=uses` lists the most
// used first, as AO3's "Sort by uses"; no param (or any other value) sorts by name. Each sort's
// direction is the API's default for it (name ascending, uses descending).

import { TagSort } from '#lib/api/api.gen.ts';

/** The query param holding the sort. */
const sortParam = 'sort';

/** The parts of a URL these read: a URL, or SvelteKit's read-only `page.url`. */
type Location = Pick<URL, 'pathname' | 'search'>;

/** The sort the URL asks for: `uses` for ?sort=uses, otherwise `name`. */
export function tagSort(url: Location): TagSort {
	return new URLSearchParams(url.search).get(sortParam) === TagSort.uses ? TagSort.uses : TagSort.name;
}

/**
 * The link to the listing at `url` sorted by `sort`: `sort` set, or dropped for `name`, the
 * other params kept, and back to page 1 (the old page number means nothing in the new order).
 */
export function tagSortHref(url: Location, sort: TagSort): string {
	const params = new URLSearchParams(url.search);
	params.delete('page');
	if (sort === TagSort.name) {
		params.delete(sortParam);
	} else {
		params.set(sortParam, sort);
	}
	const query = params.toString();
	return query === '' ? url.pathname : `${url.pathname}?${query}`;
}
