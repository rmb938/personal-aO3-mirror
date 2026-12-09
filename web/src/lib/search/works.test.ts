import { describe, expect, it } from 'vitest';

import type { WorkQueryRequest } from '#lib/api/api.gen.ts';

import {
	defaultDirection,
	defaultSort,
	needsSearch,
	parseWorkQuery,
	type SearchTerm,
	searchTerms,
	searchTextProblem,
	withoutParams,
	workQueryHref
} from './works.ts';

const at = (path: string) => new URL(path, 'https://mirror.test');

/** The IDs 1 to n. */
const idsTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

describe('parseWorkQuery', () => {
	it.each<[string, WorkQueryRequest]>([
		['/', {}],
		['/?page=2&other=x', {}],
		['/?q=lorem+ipsum', { q: 'lorem ipsum' }],
		['/?q=lorem&sort=best_match', { q: 'lorem', sort: 'best_match' }],
		['/?sort=words&direction=asc', { sort: 'words', direction: 'asc' }],
		['/?complete=1&crossover=0&fetched=1', { complete: true, crossover: false, fetched: true }],
		['/?single_chapter=1', { single_chapter: true }],
		['/?tag=7&tag=3&exclude_tag=9', { tag_ids: [7, 3], exclude_tag_ids: [9] }],
		// A tag in both lists is the API's to answer (nothing matches), not a refusal.
		['/?tag=7&exclude_tag=7', { tag_ids: [7], exclude_tag_ids: [7] }],
		[`/?tag=${String(Number.MAX_SAFE_INTEGER)}`, { tag_ids: [Number.MAX_SAFE_INTEGER] }],
		[`/?${Array.from({ length: 20 }, (_, i) => `tag=${String(i + 1)}`).join('&')}`, { tag_ids: idsTo(20) }],
		['/?tag=&exclude_tag=', {}],
		// Empty params are the same as absent ones: a cleared form field.
		['/?q=&sort=&complete=', {}]
	])('%s', (path, want) => {
		expect(parseWorkQuery(at(path))).toEqual({ query: want, dropped: [] });
	});

	it.each<[string, WorkQueryRequest, string[]]>([
		['/?sort=popularity', {}, ['sort']],
		['/?sort=best_match', {}, ['sort']],
		['/?direction=up&sort=hits', { sort: 'hits' }, ['direction']],
		['/?complete=yes&crossover=true&fetched=2', {}, ['complete', 'crossover', 'fetched']],
		['/?single_chapter=0', {}, ['single_chapter']],
		['/?sort=words&sort=hits', {}, ['sort']],
		// A tag list is used whole or not at all.
		['/?tag=7&tag=x&exclude_tag=3', { exclude_tag_ids: [3] }, ['tag']],
		['/?tag=0', {}, ['tag']],
		['/?tag=07', {}, ['tag']],
		[`/?tag=${String(Number.MAX_SAFE_INTEGER + 1)}`, {}, ['tag']],
		['/?exclude_tag=4&exclude_tag=4', {}, ['exclude_tag']],
		[`/?${Array.from({ length: 21 }, (_, i) => `tag=${String(i + 1)}`).join('&')}`, {}, ['tag']],
		['/?complete=x&tag=y&sort=z', {}, ['sort', 'tag', 'complete']],
		// q is left out, so best_match has nothing to rank by.
		['/?q=-lorem&sort=best_match', {}, ['q', 'sort']],
		[`/?q=${'x'.repeat(257)}&complete=1`, { complete: true }, ['q']]
	])('%s drops what the API would refuse', (path, want, dropped) => {
		expect(parseWorkQuery(at(path))).toEqual({ query: want, dropped });
	});
});

describe('workQueryHref', () => {
	it('writes the params in order, drops the page and keeps the rest', () => {
		const url = at('/tags/7?page=3&other=x&sort=hits');
		expect(
			workQueryHref(url, {
				fetched: false,
				single_chapter: true,
				crossover: true,
				complete: false,
				exclude_tag_ids: [5],
				tag_ids: [9, 2],
				direction: 'asc',
				sort: 'best_match',
				q: 'lorem "ipsum dolor"'
			})
		).toBe(
			'/tags/7?other=x&q=lorem+%22ipsum+dolor%22&sort=best_match&direction=asc&tag=9&tag=2&exclude_tag=5&complete=0&crossover=1&single_chapter=1&fetched=0'
		);
	});

	it('replaces the tags the URL had', () => {
		expect(workQueryHref(at('/?tag=1&exclude_tag=2&tag=3'), { tag_ids: [4] })).toBe('/?tag=4');
	});

	it('is the bare path with nothing set', () => {
		expect(workQueryHref(at('/?q=lorem&page=2'), {})).toBe('/');
	});

	it('round-trips through parseWorkQuery', () => {
		const query: WorkQueryRequest = {
			q: 'lorem',
			sort: 'kudos',
			tag_ids: [3, 1],
			exclude_tag_ids: [2],
			complete: true,
			single_chapter: true
		};
		expect(parseWorkQuery(at(workQueryHref(at('/'), query)))).toEqual({ query, dropped: [] });
	});
});

describe('withoutParams', () => {
	it('removes the named params and keeps the rest', () => {
		expect(withoutParams(at('/?sort=x&page=2&complete=y'), ['sort', 'complete'])).toBe('/?page=2');
		expect(withoutParams(at('/creators/3?sort=x'), ['sort'])).toBe('/creators/3');
	});
});

describe('needsSearch', () => {
	it.each<[WorkQueryRequest, boolean]>([
		[{}, false],
		[{ sort: 'words', direction: 'asc' }, false],
		[{ q: 'lorem' }, true],
		[{ complete: false }, true],
		[{ single_chapter: true }, true],
		[{ tag_ids: [1] }, true],
		[{ sort: 'words', exclude_tag_ids: [1] }, true]
	])('%j: %s', (query, want) => {
		expect(needsSearch(query)).toBe(want);
	});
});

describe('defaults', () => {
	it('sorts by best match only with search text', () => {
		expect(defaultSort(undefined)).toBe('revised');
		expect(defaultSort('')).toBe('revised');
		expect(defaultSort('lorem')).toBe('best_match');
	});

	it('sorts names A to Z and the rest highest first', () => {
		expect(defaultDirection('title')).toBe('asc');
		expect(defaultDirection('creator')).toBe('asc');
		expect(defaultDirection('revised')).toBe('desc');
		expect(defaultDirection('best_match')).toBe('desc');
	});
});

// The same cases as internal/searchquery's TestTerms, so the two stay in step.
describe('searchTerms', () => {
	const w = (text: string): SearchTerm => ({ text, exclude: false });
	const x = (text: string): SearchTerm => ({ text, exclude: true });
	const privateUse = '\u{E000}';

	it.each<[string, SearchTerm[]]>([
		['', []],
		['   ', []],
		['lorem', [w('lorem')]],
		['  lorem   ipsum ', [w('lorem'), w('ipsum')]],
		['"lorem  ipsum" dolor', [w('lorem ipsum'), w('dolor')]],
		['lorem "ipsum dolor', [w('lorem'), w('ipsum dolor')]],
		['lorem"ipsum dolor"sit', [w('lorem'), w('ipsum dolor'), w('sit')]],
		['-lorem ipsum', [x('lorem'), w('ipsum')]],
		['ipsum -"lorem dolor"', [w('ipsum'), x('lorem dolor')]],
		['lorem-ipsum', [w('lorem-ipsum')]],
		['- lorem', [w('lorem')]],
		['--lorem', [x('-lorem')]],
		['- -- "" " " !!! ... ipsum', [w('ipsum')]],
		['title:lorem OR ipsum* NEAR(a)', [w('title:lorem'), w('OR'), w('ipsum*'), w('NEAR(a)')]],
		[`lorem 42 ${privateUse}`, [w('lorem'), w('42'), w(privateUse)]],
		['lorem ipsum　dolor', [w('lorem'), w('ipsum'), w('dolor')]]
	])('%j', (q, want) => {
		expect(searchTerms(q)).toEqual(want);
	});
});

describe('searchTextProblem', () => {
	it.each(['lorem', '-lorem ipsum', 'é'.repeat(256), Array.from({ length: 16 }, () => 'w').join(' ')])(
		'takes %j',
		(q) => {
			expect(searchTextProblem(q)).toBeUndefined();
		}
	);

	it.each([
		['too long', 'x'.repeat(257)],
		['a control character', 'lorem\tipsum'],
		['a lone surrogate', 'lorem \ud800'],
		['17 terms', Array.from({ length: 17 }, () => 'w').join(' ')],
		['only excluded terms', '-lorem -ipsum'],
		['no letters or digits', '!!! ...']
	])('refuses %s', (_name, q) => {
		expect(searchTextProblem(q)).toBeDefined();
	});
});
