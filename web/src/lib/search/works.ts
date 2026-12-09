// A works list's sort and filters in the URL (docs/part4-ui.md Part 4b, "Filter state"): the
// query string ⇄ the body of QUERY /works. The URL holds what the reader chose, so Back, reload
// and bookmarks keep it. A value the API would refuse is left out, so a URL these accept never
// gets a 422; the list rewrites the URL without it and says so.
//
// Stages 14a and 14b-2: q, sort, direction, the tags to include and exclude (repeated `tag` and
// `exclude_tag` params, IDs never names) and the yes/no filters. The rest of WorkQuery comes in
// 14c.

import { SortDirection, type WorkQueryRequest, WorkSort } from '#lib/api/api.gen.ts';
import { parseId } from '#lib/work/meta.ts';

/** The query params these read and write, in the order a URL lists them. */
const params = [
	'q',
	'sort',
	'direction',
	'tag',
	'exclude_tag',
	'complete',
	'crossover',
	'single_chapter',
	'fetched'
] as const;

/** The query params that hold one value. */
type SingleParam = Exclude<(typeof params)[number], 'tag' | 'exclude_tag'>;

/** The API's cap on each tag list (`tag_ids`, `exclude_tag_ids`). */
export const maxFilterTags = 20;

/** What the URL asks for, and the params it holds that can't be used. */
export interface ParsedWorkQuery {
	query: WorkQueryRequest;
	/** The names of the params left out, in `params` order. Empty when all were fine. */
	dropped: string[];
}

/** The parts of a URL these read: a URL, or SvelteKit's read-only `page.url`. */
type Location = Pick<URL, 'pathname' | 'search'>;

/** The API's caps on `q` (internal/web/api/request/work_query.go). */
const maxQueryRunes = 256;
const maxTerms = 16;

/**
 * The sort and filters in `url`'s query string. A param that is absent, empty or not a value the
 * API takes is not in `query`; the ones present but unusable are named in `dropped`.
 */
export function parseWorkQuery(url: Location): ParsedWorkQuery {
	const search = new URLSearchParams(url.search);
	const query: WorkQueryRequest = {};
	const dropped: string[] = [];
	const read = (name: SingleParam, ok: (raw: string) => boolean): string | undefined => {
		const raw = search.get(name);
		if (raw === null || raw === '') {
			return undefined;
		}
		if (search.getAll(name).length > 1 || !ok(raw)) {
			dropped.push(name);
			return undefined;
		}
		return raw;
	};

	const q = read('q', (raw) => searchTextProblem(raw) === undefined);
	if (q !== undefined) {
		query.q = q;
	}
	// best_match ranks by the search text, so it needs q.
	const sort = read('sort', (raw) => isWorkSort(raw) && (raw !== WorkSort.best_match || q !== undefined));
	if (sort !== undefined) {
		query.sort = sort as WorkSort;
	}
	const direction = read('direction', isSortDirection);
	if (direction !== undefined) {
		query.direction = direction as SortDirection;
	}
	// A tag list is used whole or not at all: IDs, distinct, at most 20 (the API's rules).
	const readIds = (name: 'tag' | 'exclude_tag'): number[] | undefined => {
		const raws = search.getAll(name).filter((raw) => raw !== '');
		if (raws.length === 0) {
			return undefined;
		}
		const ids = raws.map(parseId);
		if (ids.length > maxFilterTags || ids.some((id) => id === undefined) || new Set(ids).size !== ids.length) {
			dropped.push(name);
			return undefined;
		}
		return ids as number[];
	};
	const tagIds = readIds('tag');
	if (tagIds !== undefined) {
		query.tag_ids = tagIds;
	}
	const excludeTagIds = readIds('exclude_tag');
	if (excludeTagIds !== undefined) {
		query.exclude_tag_ids = excludeTagIds;
	}
	for (const name of ['complete', 'crossover', 'fetched'] as const) {
		const v = read(name, (raw) => raw === '1' || raw === '0');
		if (v !== undefined) {
			query[name] = v === '1';
		}
	}
	// The API's false is the same as leaving it out, so only 1 means anything.
	if (read('single_chapter', (raw) => raw === '1') !== undefined) {
		query.single_chapter = true;
	}
	return { query, dropped };
}

/**
 * The link to the list at `url` with `query`'s sort and filters: these params set from it (or
 * removed), other params kept, and back to page 1 (the old page number means nothing in the new
 * list).
 */
export function workQueryHref(url: Location, query: WorkQueryRequest): string {
	const search = new URLSearchParams(url.search);
	search.delete('page');
	for (const name of params) {
		search.delete(name);
	}
	const flag = (v: boolean | undefined) => (v === undefined ? undefined : v ? '1' : '0');
	const ids = (list: number[] | undefined) => list?.map(String) ?? [];
	const values: Record<(typeof params)[number], string | string[] | undefined> = {
		q: query.q,
		sort: query.sort,
		direction: query.direction,
		tag: ids(query.tag_ids),
		exclude_tag: ids(query.exclude_tag_ids),
		complete: flag(query.complete),
		crossover: flag(query.crossover),
		single_chapter: query.single_chapter === true ? '1' : undefined,
		fetched: flag(query.fetched)
	};
	for (const name of params) {
		const v = values[name];
		for (const one of Array.isArray(v) ? v : [v]) {
			if (one !== undefined && one !== '') {
				search.append(name, one);
			}
		}
	}
	const qs = search.toString();
	return qs === '' ? url.pathname : `${url.pathname}?${qs}`;
}

/** `url` without the params `dropped` names, for rewriting a URL that held unusable ones. */
export function withoutParams(url: Location, dropped: readonly string[]): string {
	const search = new URLSearchParams(url.search);
	for (const name of dropped) {
		search.delete(name);
	}
	const qs = search.toString();
	return qs === '' ? url.pathname : `${url.pathname}?${qs}`;
}

/**
 * Whether the list needs `QUERY`: it filters or searches. A sort and direction alone go through
 * the `GET` route, which takes them as params and doesn't count against the search rate limit.
 */
export function needsSearch(query: WorkQueryRequest): boolean {
	return Object.entries(query).some(([key, v]) => key !== 'sort' && key !== 'direction' && v !== undefined);
}

/** The sort the API uses when none is given: best match with search text, else date updated. */
export function defaultSort(q: string | undefined): WorkSort {
	return q === undefined || q === '' ? WorkSort.revised : WorkSort.best_match;
}

/** The direction the API uses for `sort` when none is given: A to Z for names, else highest first. */
export function defaultDirection(sort: WorkSort): SortDirection {
	return sort === WorkSort.title || sort === WorkSort.creator ? SortDirection.asc : SortDirection.desc;
}

/**
 * Why the API would refuse `q` as search text, or undefined when it would take it: at most 256
 * characters, no control characters, and 1 to 16 words or quoted phrases with at least one not
 * excluded.
 */
export function searchTextProblem(q: string): string | undefined {
	// The API counts code points (Go runes), which is what spreading a string gives.
	// eslint-disable-next-line @typescript-eslint/no-misused-spread -- code points are meant, not graphemes
	if (!q.isWellFormed() || [...q].length > maxQueryRunes || /\p{Cc}/u.test(q)) {
		return `Search text must be at most ${String(maxQueryRunes)} characters, with no control characters.`;
	}
	const terms = searchTerms(q);
	if (terms.length > maxTerms) {
		return `Search text can have at most ${String(maxTerms)} words or quoted phrases.`;
	}
	if (!terms.some((t) => !t.exclude)) {
		return 'Search text needs a word or phrase to look for, not only ones to leave out (-word).';
	}
	return undefined;
}

/** One word or quoted phrase of search text. */
export interface SearchTerm {
	/** The word, or the phrase's words joined by single spaces. */
	text: string;
	/** A leading '-': no match may contain it. */
	exclude: boolean;
}

/** A Unicode space, as Go's unicode.IsSpace. */
const space = /\p{White_Space}/u;
/** A character the search index keeps in a word, as Go's searchquery.isTokenRune. */
const tokenRune = /[\p{L}\p{N}\p{Co}]/u;

/**
 * The terms of search text, as the API splits them (internal/searchquery Terms): words, "quoted
 * phrases" (an unclosed quote runs to the end) and a leading '-' to exclude one. A term with no
 * letter or digit is dropped, since the index has nothing to match it with.
 */
export function searchTerms(q: string): SearchTerm[] {
	const out: SearchTerm[] = [];
	const add = (text: string, exclude: boolean) => {
		const words = text.split(/\p{White_Space}+/u).filter((w) => w !== '');
		const joined = words.join(' ');
		if (tokenRune.test(joined)) {
			out.push({ text: joined, exclude });
		}
	};
	let rest = q;
	while (rest !== '') {
		rest = rest.replace(/^\p{White_Space}+/u, '');
		const exclude = rest.startsWith('-');
		if (exclude) {
			rest = rest.slice(1);
		}
		if (rest.startsWith('"')) {
			const close = rest.indexOf('"', 1);
			add(close < 0 ? rest.slice(1) : rest.slice(1, close), exclude);
			rest = close < 0 ? '' : rest.slice(close + 1);
			continue;
		}
		// A word ends at a space or at a quote, which starts a phrase.
		let end = 0;
		while (end < rest.length && rest[end] !== '"' && !space.test(rest.charAt(end))) {
			end++;
		}
		add(rest.slice(0, end), exclude);
		rest = rest.slice(end);
	}
	return out;
}

function isWorkSort(raw: string): boolean {
	return (Object.values(WorkSort) as string[]).includes(raw);
}

function isSortDirection(raw: string): boolean {
	return (Object.values(SortDirection) as string[]).includes(raw);
}
