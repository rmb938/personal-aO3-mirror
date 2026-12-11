import { describe, expect, it } from 'vitest';

import { searchFailure } from './failure.ts';

const problem = (slug: string) => ({ type: `https://ao3mirror.invalid/problems#${slug}`, title: 'x', status: 429 });

describe('searchFailure', () => {
	it('says how long to wait after a rate limit', () => {
		const headers = new Headers({ 'Retry-After': '7' });
		expect(searchFailure({ status: 429, data: problem('rate-limited'), headers })).toBe(
			'Searching too fast. Try again in 7 seconds.'
		);
	});

	it('says "a moment" without a usable Retry-After', () => {
		expect(searchFailure({ status: 429, data: problem('rate-limited'), headers: new Headers() })).toBe(
			'Searching too fast. Try again in a moment.'
		);
	});
});
