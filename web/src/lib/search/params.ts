// A listing's search in the URL (docs/part4-ui.md Part 4b, "Filter state"): reading the query
// params a listing takes, leaving out the ones the API would refuse, and writing them back. The
// works lists (works.ts) and the tag and creator searches (tags.ts, creators.ts) share these.

import { SortDirection } from '#lib/api/api.gen.ts';

/** The directions a listing's `direction` param takes. */
export const sortDirections = Object.values(SortDirection);

/** The parts of a URL these read: a URL, or SvelteKit's read-only `page.url`. */
export type Location = Pick<URL, 'pathname' | 'search'>;

/** Reads a query string's params, noting the ones present but unusable in `dropped`. */
export class ParamReader {
	/** The names of the params left out, in the order they were read. */
	readonly dropped: string[] = [];
	readonly #search: URLSearchParams;

	constructor(url: Location) {
		this.#search = new URLSearchParams(url.search);
	}

	/**
	 * The one value of `name`: undefined when absent or empty, and dropped when repeated or not
	 * `ok`.
	 */
	one(name: string, ok: (raw: string) => boolean): string | undefined {
		const raw = this.#search.get(name);
		if (raw === null || raw === '') {
			return undefined;
		}
		if (this.#search.getAll(name).length > 1 || !ok(raw)) {
			this.dropped.push(name);
			return undefined;
		}
		return raw;
	}

	/**
	 * The values of the repeated param `name`, used whole or not at all: each value parses, they
	 * are distinct and there are at most `max` (the API's rules for its lists). Empty values are
	 * ignored; undefined when none is left.
	 */
	list<T>(name: string, parse: (raw: string) => T | undefined, max: number): T[] | undefined {
		const raws = this.#search.getAll(name).filter((raw) => raw !== '');
		if (raws.length === 0) {
			return undefined;
		}
		const values = raws.map(parse);
		if (values.length > max || values.some((v) => v === undefined) || new Set(values).size !== values.length) {
			this.dropped.push(name);
			return undefined;
		}
		return values as T[];
	}
}

/**
 * The link to `url` with the params `names` set from `values` (a list repeats the param; an
 * undefined or empty value leaves it out), other params kept, and back to page 1 (the old page
 * number means nothing in a new search). The params are written in `names` order.
 */
export function hrefWith<N extends string>(
	url: Location,
	names: readonly N[],
	values: Record<N, string | readonly string[] | undefined>
): string {
	const search = new URLSearchParams(url.search);
	search.delete('page');
	for (const name of names) {
		search.delete(name);
	}
	for (const name of names) {
		const v: string | readonly string[] | undefined = values[name];
		const list: readonly (string | undefined)[] = typeof v === 'string' || v === undefined ? [v] : v;
		for (const one of list) {
			if (one !== undefined && one !== '') {
				search.append(name, one);
			}
		}
	}
	return withSearch(url.pathname, search);
}

/** `url` without the params `dropped` names, for rewriting a URL that held unusable ones. */
export function withoutParams(url: Location, dropped: readonly string[]): string {
	const search = new URLSearchParams(url.search);
	for (const name of dropped) {
		search.delete(name);
	}
	return withSearch(url.pathname, search);
}

/** The note for a link whose `dropped` params were left out. */
export function droppedNotice(dropped: readonly string[]): string {
	return `Left out filters this link had that can't be used: ${dropped.join(', ')}.`;
}

/** Whether `raw` is one of `values` (a generated enum's). */
export function isOneOf<T extends string>(values: readonly T[], raw: string): raw is T {
	return (values as readonly string[]).includes(raw);
}

function withSearch(pathname: string, search: URLSearchParams): string {
	const qs = search.toString();
	return qs === '' ? pathname : `${pathname}?${qs}`;
}
