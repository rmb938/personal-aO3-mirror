// Tag searches over QUERY /tags. The tag picker (docs/part4-ui.md Part 4b, "Tag picker"): which
// typed names it sends and the order it offers the answers in. The tag search page (stage 14d):
// its name, types, wrangling status, sort and direction in the URL (`name`, repeated `type`,
// `canonical` as 1 or 0, `sort`, `direction`), as works.ts does for works lists. Pure
// functions, so they are unit-tested.

import { SortDirection, type TagListItem, type TagQueryRequest, TagSort, TagType } from '#lib/api/api.gen.ts';

import { nameProblem, tagNameCaps } from './names.ts';
import { hrefWith, isOneOf, type Location, ParamReader, sortDirections } from './params.ts';

/** The picker searches once this many characters are typed. */
export const minPickerChars = 2;

/** Why the API would refuse `name` as a tag search (nameProblem), or undefined. */
export function tagNameProblem(name: string): string | undefined {
	return nameProblem(name, tagNameCaps);
}

/**
 * The picker's suggestions: canonical tags first (the ones AO3's filters offer), then the rest,
 * each keeping the API's order (most used first), without the tags already chosen.
 */
export function pickerOrder(items: readonly TagListItem[], chosen: ReadonlySet<number>): TagListItem[] {
	const open = items.filter((t) => !chosen.has(t.id));
	return [...open.filter((t) => t.canonical === true), ...open.filter((t) => t.canonical !== true)];
}

/** The tag types a search can ask for, in AO3's order (the API's). */
export const tagTypes = Object.values(TagType);

const tagSorts = Object.values(TagSort);

/** The query params the tag search reads and writes, in the order a URL lists them. */
const tagSearchParams = ['name', 'type', 'canonical', 'sort', 'direction'] as const;

/** What a tag search's URL asks for, and the params it holds that can't be used. */
export interface ParsedTagSearch {
	query: TagQueryRequest;
	/** The names of the params left out. Empty when all were fine. */
	dropped: string[];
}

/**
 * The tag search in `url`'s query string. A param that is absent, empty or not a value the API
 * takes is not in `query`; the ones present but unusable are named in `dropped`.
 */
export function parseTagSearch(url: Location): ParsedTagSearch {
	const reader = new ParamReader(url);
	const query: TagQueryRequest = {};
	const name = reader.one('name', (raw) => tagNameProblem(raw) === undefined);
	if (name !== undefined) {
		query.name = name;
	}
	const types = reader.list('type', (raw) => (isOneOf(tagTypes, raw) ? raw : undefined), tagTypes.length);
	if (types !== undefined) {
		query.types = types;
	}
	const canonical = reader.one('canonical', (raw) => raw === '1' || raw === '0');
	if (canonical !== undefined) {
		query.canonical = canonical === '1';
	}
	const sort = reader.one('sort', (raw) => isOneOf(tagSorts, raw));
	if (sort !== undefined) {
		query.sort = sort as TagSort;
	}
	const direction = reader.one('direction', (raw) => isOneOf(sortDirections, raw));
	if (direction !== undefined) {
		query.direction = direction as SortDirection;
	}
	return { query, dropped: reader.dropped };
}

/**
 * The link to the tag search at `url` with `query`'s filters, sort and direction (types in the
 * API's order), other params kept, back on page 1.
 */
export function tagSearchHref(url: Location, query: TagQueryRequest): string {
	return hrefWith(url, tagSearchParams, {
		name: query.name,
		type: tagTypes.filter((t) => query.types?.includes(t)),
		canonical: query.canonical === undefined ? undefined : query.canonical ? '1' : '0',
		sort: query.sort,
		direction: query.direction
	});
}

/** The direction the API uses for `sort` when none is given: A to Z by name, most uses first. */
export function defaultTagDirection(sort: TagSort): SortDirection {
	return sort === TagSort.uses ? SortDirection.desc : SortDirection.asc;
}
