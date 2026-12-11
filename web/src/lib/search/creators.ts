// The creator search page (docs/part4-ui.md Part 4b, stage 14d) over QUERY /creators: its name,
// sort and direction in the URL (`name`, `sort`, `direction`), as works.ts does for works lists.
// Pure functions, so they are unit-tested.

import { type CreatorQueryRequest, CreatorSort, SortDirection } from '#lib/api/api.gen.ts';

import { creatorNameCaps, nameProblem } from './names.ts';
import { hrefWith, isOneOf, type Location, ParamReader, sortDirections } from './params.ts';

const creatorSorts = Object.values(CreatorSort);

/** The query params the creator search reads and writes, in the order a URL lists them. */
const creatorSearchParams = ['name', 'sort', 'direction'] as const;

/** What a creator search's URL asks for, and the params it holds that can't be used. */
export interface ParsedCreatorSearch {
	query: CreatorQueryRequest;
	/** The names of the params left out. Empty when all were fine. */
	dropped: string[];
}

/** Why the API would refuse `name` as a creator search (nameProblem), or undefined. */
export function creatorNameProblem(name: string): string | undefined {
	return nameProblem(name, creatorNameCaps);
}

/**
 * The creator search in `url`'s query string. A param that is absent, empty or not a value the
 * API takes is not in `query`; the ones present but unusable are named in `dropped`.
 */
export function parseCreatorSearch(url: Location): ParsedCreatorSearch {
	const reader = new ParamReader(url);
	const query: CreatorQueryRequest = {};
	const name = reader.one('name', (raw) => creatorNameProblem(raw) === undefined);
	if (name !== undefined) {
		query.name = name;
	}
	const sort = reader.one('sort', (raw) => isOneOf(creatorSorts, raw));
	if (sort !== undefined) {
		query.sort = sort as CreatorSort;
	}
	const direction = reader.one('direction', (raw) => isOneOf(sortDirections, raw));
	if (direction !== undefined) {
		query.direction = direction as SortDirection;
	}
	return { query, dropped: reader.dropped };
}

/** The link to the creator search at `url` with `query`'s name, sort and direction, back on page 1. */
export function creatorSearchHref(url: Location, query: CreatorQueryRequest): string {
	return hrefWith(url, creatorSearchParams, { name: query.name, sort: query.sort, direction: query.direction });
}

/** The direction the API uses for `sort` when none is given: A to Z by name, most works first. */
export function defaultCreatorDirection(sort: CreatorSort): SortDirection {
	return sort === CreatorSort.works ? SortDirection.desc : SortDirection.asc;
}
