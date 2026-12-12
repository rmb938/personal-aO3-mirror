// The jobs list's filters in the URL (docs/part4-ui.md Part 4b, stage 15b): `state`, `kind` and
// `source_id`, as GET /jobs takes them. Pure functions, so they are unit-tested.

import { JobKind, JobState, type ListJobsParams } from '#lib/api/api.gen.ts';
import { hrefWith, isOneOf, type Location, ParamReader } from '#lib/search/params.ts';
import { parseId } from '#lib/work/meta.ts';

export const jobStates = Object.values(JobState);
export const jobKinds = Object.values(JobKind);

/** The query params the jobs list reads and writes, in the order a URL lists them. */
const jobFilterParams = ['state', 'kind', 'source_id'] as const;

/** The jobs list's filters: GET /jobs's params but the paging. */
export type JobFilter = Pick<ListJobsParams, 'state' | 'kind' | 'source_id'>;

/** What a jobs list's URL asks for, and the params it holds that can't be used. */
export interface ParsedJobFilter {
	filter: JobFilter;
	/** The names of the params left out. Empty when all were fine. */
	dropped: string[];
}

/**
 * The filters in `url`'s query string. A param that is absent, empty or not a value the API
 * takes is not in `filter`; the ones present but unusable are named in `dropped`.
 */
export function parseJobFilter(url: Location): ParsedJobFilter {
	const reader = new ParamReader(url);
	const filter: JobFilter = {};
	const state = reader.one('state', (raw) => isOneOf(jobStates, raw));
	if (state !== undefined) {
		filter.state = state as JobState;
	}
	const kind = reader.one('kind', (raw) => isOneOf(jobKinds, raw));
	if (kind !== undefined) {
		filter.kind = kind as JobKind;
	}
	const source = reader.one('source_id', (raw) => parseId(raw) !== undefined);
	if (source !== undefined) {
		filter.source_id = Number(source);
	}
	return { filter, dropped: reader.dropped };
}

/** The link to the jobs list at `url` with `filter`, other params kept, back on page 1. */
export function jobFilterHref(url: Location, filter: JobFilter): string {
	return hrefWith(url, jobFilterParams, {
		state: filter.state,
		kind: filter.kind,
		source_id: filter.source_id === undefined ? undefined : String(filter.source_id)
	});
}

/**
 * The link to the jobs list showing `filter`, for the status and source pages. `path` is the
 * list's path, `resolve('/(app)/jobs')` (resolved by the caller, so this stays a plain module).
 */
export function jobsHref(path: string, filter: JobFilter): string {
	return jobFilterHref({ pathname: path, search: '' }, filter);
}
