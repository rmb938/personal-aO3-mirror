// Adding a source (docs/part4-ui.md stage 16b): the form's request body, where the API's answers
// point, and which field each validation error belongs to. Pure, so it is unit-tested; the pages
// add the links.

import { JobState, Order, type SourceAddRequest } from '#lib/api/api.gen.ts';

import { parseDuration } from './format.ts';

/** Every listing order, in the API's order, for the form's select. */
export const orders = Object.values(Order);

/** The add form as the inputs hold it: '' (or null) leaves an option to the server's default. */
export interface AddForm {
	url: string;
	order: Order | '';
	/** A number input's value: null when empty. */
	priority: number | null;
	/** A Go duration ("6h", "90m"). */
	poll: string;
}

/** The request body for `form`: blank options are left out, so the server's defaults apply. */
export function addRequest(form: AddForm): SourceAddRequest {
	const body: SourceAddRequest = { url: form.url.trim() };
	if (form.order !== '') {
		body.order = form.order;
	}
	if (form.priority !== null && form.priority !== 0) {
		body.priority = form.priority;
	}
	const poll = form.poll.trim();
	if (poll !== '') {
		body.poll_interval = poll;
	}
	return body;
}

/** The members the form shows a validation error under (the body's members). */
export type AddField = 'url' | 'order' | 'priority' | 'poll_interval';

const addFields = new Set<string>(['url', 'order', 'priority', 'poll_interval']);

/** The API's priority bounds (SourceAddRequest.priority). */
const maxPriority = 1000;

/**
 * What the form holds that the API couldn't read at all, by field. The API decodes a priority
 * that isn't a whole number, or a poll interval that isn't a Go duration, as a malformed body,
 * which names no member; so they are caught here. Their ranges, and which AO3 links can be
 * sources, are left to the API, whose answer names each field.
 */
export function formErrors(form: AddForm): Partial<Record<AddField, string>> {
	const out: Partial<Record<AddField, string>> = {};
	if (form.url.trim() === '') {
		out.url = 'Paste an AO3 link.';
	}
	if (form.priority !== null && (!Number.isInteger(form.priority) || Math.abs(form.priority) > maxPriority)) {
		out.priority = `Use a whole number from -${String(maxPriority)} to ${String(maxPriority)}.`;
	}
	const poll = form.poll.trim();
	if (poll !== '' && parseDuration(poll) === undefined) {
		out.poll_interval = 'Use a duration such as 6h, 90m or 1h30m.';
	}
	return out;
}

/**
 * Each invalid member's detail, from a validation-error, by member. The details are the API's
 * fixed catalogue messages (docs/api/problems.md), never built from the request, so they can be
 * shown as they are; for a URL AO3 doesn't serve as a source, the detail is the hint saying why.
 */
export function fieldErrors(data: unknown): Partial<Record<AddField, string>> {
	const out: Partial<Record<AddField, string>> = {};
	if (typeof data !== 'object' || data === null || !('errors' in data) || !Array.isArray(data.errors)) {
		return out;
	}
	for (const e of data.errors as unknown[]) {
		if (typeof e !== 'object' || e === null || !('pointer' in e) || !('detail' in e)) {
			continue;
		}
		const { pointer, detail } = e;
		if (typeof pointer !== 'string' || typeof detail !== 'string' || !pointer.startsWith('/')) {
			continue;
		}
		const member = pointer.slice(1);
		if (addFields.has(member)) {
			out[member as AddField] ??= detail;
		}
	}
	return out;
}

/** The source ID in a source's Location (`/api/v1/sources/{id}`), or undefined if it is none. */
export function locationSourceId(location: string | null): number | undefined {
	const m = location === null ? null : /^\/api\/v1\/sources\/([1-9]\d{0,15})$/.exec(location);
	if (m === null) {
		return undefined;
	}
	const id = Number(m[1]);
	return Number.isSafeInteger(id) ? id : undefined;
}

/** Whether a source add's job has stopped for good, so its page stops checking. */
export function addFinished(state: JobState): boolean {
	return state === JobState.done || state === JobState.failed || state === JobState.cancelled;
}

/**
 * The add page with `url` filled in, for the "Mirror this on AO3" links. `path` is the page's
 * path, `resolve('/(app)/sources/new')` (resolved by the caller, so this stays a plain module).
 */
export function mirrorHref(path: string, url: string): string {
	return `${path}?${new URLSearchParams({ url }).toString()}`;
}
