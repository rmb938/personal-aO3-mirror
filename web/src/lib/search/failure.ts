// What a search (a QUERY route, under the search rate limit) shows when the API says no.

import { problemSlug } from '#lib/api/problem.ts';
import { describeFailure, type Failure, plural, retryAfterSeconds } from '#lib/auth/messages.ts';

/**
 * The message for a failed search: "Searching too fast" with the wait for the search rate
 * limit, otherwise describeFailure's. A caller leaves a 401 alone: it fired onSessionLost, and
 * the layout is on its way to the login page.
 */
export function searchFailure(res: Failure): string {
	if (problemSlug(res.data) !== 'rate-limited') {
		return describeFailure(res, '').text;
	}
	const wait = retryAfterSeconds(res.headers);
	return wait === undefined
		? 'Searching too fast. Try again in a moment.'
		: `Searching too fast. Try again in ${plural(wait, 'second')}.`;
}
