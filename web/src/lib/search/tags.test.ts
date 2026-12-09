import { describe, expect, it } from 'vitest';

import type { TagListItem } from '#lib/api/api.gen.ts';

import { pickerOrder, tagNameProblem } from './tags.ts';

describe('tagNameProblem', () => {
	it.each(['lo', 'lorem ipsum', '  lorem  ', 'é'.repeat(256), Array.from({ length: 16 }, () => 'w').join(' ')])(
		'takes %j',
		(name) => {
			expect(tagNameProblem(name)).toBeUndefined();
		}
	);

	it.each([
		['only spaces', '   '],
		['too long', 'x'.repeat(257)],
		['a control character', 'lorem\tipsum'],
		['a lone surrogate', 'lorem \ud800'],
		['17 words', Array.from({ length: 17 }, () => 'w').join(' ')]
	])('refuses %s', (_name, name) => {
		expect(tagNameProblem(name)).toBeDefined();
	});
});

describe('pickerOrder', () => {
	const tag = (id: number, canonical: boolean | null): TagListItem => ({
		id,
		name: `Fixture Tag ${String(id)}`,
		type: 'Freeform',
		canonical,
		merger_id: null,
		uses: 10 - id
	});

	it('puts canonical tags first, each part in the API order, without chosen tags', () => {
		const items = [tag(1, false), tag(2, true), tag(3, null), tag(4, true), tag(5, true)];
		expect(pickerOrder(items, new Set([4])).map((t) => t.id)).toEqual([2, 5, 1, 3]);
	});
});
