// The query string of the API's QUERY operations (orval.config.ts). orval 8.52.0 drops their
// query params: it doesn't look up a `query` operation's parameters (@orval/core
// getOperationParameters), so it takes them all for exploded arrays and appends none, and
// `page` and `per_page` never reach the server. These operations take only those two, both
// numbers, so this writes each that is set.

/** The paging params every QUERY operation takes. */
interface PagingParams {
	page?: number;
	per_page?: number;
}

/** `page` and `per_page` as a query string (no `?`), leaving out the unset ones. */
export function queryParams(params?: PagingParams): string {
	const out = new URLSearchParams();
	if (params?.page !== undefined) {
		out.set('page', String(params.page));
	}
	if (params?.per_page !== undefined) {
		out.set('per_page', String(params.per_page));
	}
	return out.toString();
}
