// Paging for lists shown a page at a time (docs/part4-ui.md stage 13a). The page number is the
// URL's `page` param; the other params (a works list's sort and filters) stay as they are.

import { parseId } from '#lib/work/meta.ts';

/** The query param holding the page number. */
const pageParam = 'page';

/** The parts of a URL these read: a URL, or SvelteKit's read-only `page.url`. */
type Location = Pick<URL, 'pathname' | 'search'>;

/** The page number in the URL (?page=N), 1 when absent or not a number. */
export function currentPage(url: Location): number {
	return parseId(new URLSearchParams(url.search).get(pageParam) ?? '') ?? 1;
}

/** How many pages `total` items fill, at least 1 (an empty list is one empty page). */
export function pageCount(total: number, perPage: number): number {
	return Math.max(1, Math.ceil(total / perPage));
}

/**
 * The link to page `n` of the list at `url`: its path and query with `page` set, or dropped for
 * page 1, and the other params kept in their order. No fragment: a new page starts at the top.
 */
export function pageHref(url: Location, n: number): string {
	const params = new URLSearchParams(url.search);
	if (n === 1) {
		params.delete(pageParam);
	} else {
		params.set(pageParam, String(n));
	}
	const query = params.toString();
	return query === '' ? url.pathname : `${url.pathname}?${query}`;
}
