import { describe, expect, it } from 'vitest';

import type { TagListItem, TagQueryRequest } from '#lib/api/api.gen.ts';

import { defaultTagDirection, parseTagSearch, pickerOrder, tagNameProblem, tagSearchHref } from './tags.ts';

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

const at = (path: string) => new URL(path, 'https://mirror.test');

describe('parseTagSearch', () => {
	it.each<[string, TagQueryRequest]>([
		['/tags', {}],
		['/tags?page=2&other=x&name=', {}],
		['/tags?name=lorem+ipsum', { name: 'lorem ipsum' }],
		['/tags?type=Fandom&type=Character', { types: ['Fandom', 'Character'] }],
		['/tags?canonical=1', { canonical: true }],
		['/tags?canonical=0', { canonical: false }],
		['/tags?sort=uses&direction=asc', { sort: 'uses', direction: 'asc' }]
	])('reads %s', (path, query) => {
		expect(parseTagSearch(at(path))).toEqual({ query, dropped: [] });
	});

	it.each<[string, string[]]>([
		['/tags?name=lorem%09ipsum', ['name']],
		['/tags?type=Fandom&type=Fandom', ['type']],
		['/tags?type=Fandom&type=fandom', ['type']],
		['/tags?canonical=yes', ['canonical']],
		['/tags?sort=created_at&direction=up', ['sort', 'direction']],
		['/tags?sort=uses&sort=name', ['sort']]
	])('drops what %s holds that the API would refuse', (path, dropped) => {
		expect(parseTagSearch(at(path))).toEqual({ query: {}, dropped });
	});
});

describe('tagSearchHref', () => {
	it('writes the search in a fixed order, types in AO3 order, back on page 1', () => {
		const query: TagQueryRequest = {
			direction: 'asc',
			sort: 'uses',
			canonical: false,
			types: ['Freeform', 'Fandom'],
			name: 'lorem'
		};
		expect(tagSearchHref(at('/tags?page=4&name=old'), query)).toBe(
			'/tags?name=lorem&type=Fandom&type=Freeform&canonical=0&sort=uses&direction=asc'
		);
	});

	it('round-trips through parseTagSearch', () => {
		const query: TagQueryRequest = { name: 'lorem', types: ['Rating'], canonical: true, sort: 'uses' };
		expect(parseTagSearch(at(tagSearchHref(at('/tags'), query))).query).toEqual(query);
	});

	it('clears the search', () => {
		expect(tagSearchHref(at('/tags?name=lorem&type=Fandom&page=2'), {})).toBe('/tags');
	});
});

describe('defaultTagDirection', () => {
	it('is A to Z by name and most used first', () => {
		expect(defaultTagDirection('name')).toBe('asc');
		expect(defaultTagDirection('uses')).toBe('desc');
	});
});
