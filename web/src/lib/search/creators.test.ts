import { describe, expect, it } from 'vitest';

import type { CreatorQueryRequest } from '#lib/api/api.gen.ts';

import { creatorNameProblem, creatorSearchHref, defaultCreatorDirection, parseCreatorSearch } from './creators.ts';

const at = (path: string) => new URL(path, 'https://mirror.test');

describe('creatorNameProblem', () => {
	it.each(['fixture_author', ' fixture  pseud ', 'é'.repeat(128)])('takes %j', (name) => {
		expect(creatorNameProblem(name)).toBeUndefined();
	});

	it.each([
		['only spaces', '  '],
		['too long', 'x'.repeat(129)],
		['a control character', 'fixture\nauthor'],
		['17 words', Array.from({ length: 17 }, () => 'w').join(' ')]
	])('refuses %s', (_, name) => {
		expect(creatorNameProblem(name)).toMatch(/^A creator name to look for must/);
	});
});

describe('parseCreatorSearch', () => {
	it.each<[string, CreatorQueryRequest]>([
		['/creators', {}],
		['/creators?page=3&name=', {}],
		['/creators?name=fixture', { name: 'fixture' }],
		['/creators?sort=works&direction=asc', { sort: 'works', direction: 'asc' }]
	])('reads %s', (path, query) => {
		expect(parseCreatorSearch(at(path))).toEqual({ query, dropped: [] });
	});

	it('drops what the API would refuse', () => {
		expect(parseCreatorSearch(at(`/creators?name=${'x'.repeat(129)}&sort=uses&direction=down`))).toEqual({
			query: {},
			dropped: ['name', 'sort', 'direction']
		});
	});
});

describe('creatorSearchHref', () => {
	it('writes the search back on page 1 and round-trips', () => {
		const query: CreatorQueryRequest = { direction: 'asc', sort: 'works', name: 'fixture pseud' };
		const href = creatorSearchHref(at('/creators?page=2'), query);
		expect(href).toBe('/creators?name=fixture+pseud&sort=works&direction=asc');
		expect(parseCreatorSearch(at(href)).query).toEqual(query);
	});
});

describe('defaultCreatorDirection', () => {
	it('is A to Z by name and most works first', () => {
		expect(defaultCreatorDirection('name')).toBe('asc');
		expect(defaultCreatorDirection('works')).toBe('desc');
	});
});
