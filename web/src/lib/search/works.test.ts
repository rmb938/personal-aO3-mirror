import { describe, expect, it } from 'vitest';

import type { WorkQueryRequest } from '#lib/api/api.gen.ts';

import {
	countRange,
	dateRange,
	defaultDirection,
	defaultSort,
	isDate,
	languageProblem,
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
		['/?q=&sort=&complete=', {}],
		['/?language=Lorem+Ipsum', { language: 'Lorem Ipsum' }],
		[`/?language=${'é'.repeat(100)}`, { language: 'é'.repeat(100) }],
		['/?status=deleted&status=ok', { statuses: ['deleted', 'ok'] }],
		[
			'/?words_min=1000&words_max=5000&kudos_min=0&hits_max=2147483647&comments_min=3&comments_max=3&bookmarks_max=0',
			{
				words: { min: 1000, max: 5000 },
				kudos: { min: 0 },
				hits: { max: 2147483647 },
				comments: { min: 3, max: 3 },
				bookmarks: { max: 0 }
			}
		],
		[
			'/?revised_from=2025-01-02&revised_to=2025-01-02&published_to=2024-02-29',
			{ revised: { from: '2025-01-02', to: '2025-01-02' }, published: { to: '2024-02-29' } }
		],
		['/?words_min=&revised_from=&language=&status=', {}]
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
		[`/?q=${'x'.repeat(257)}&complete=1`, { complete: true }, ['q']],
		[`/?language=${'x'.repeat(101)}`, {}, ['language']],
		['/?language=lorem%0Aipsum', {}, ['language']],
		['/?language=a&language=b', {}, ['language']],
		// A status list is used whole or not at all.
		['/?status=ok&status=gone', {}, ['status']],
		['/?status=ok&status=ok', {}, ['status']],
		['/?words_min=-1&words_max=x', {}, ['words_min', 'words_max']],
		['/?kudos_min=1.5&kudos_max=10', { kudos: { max: 10 } }, ['kudos_min']],
		['/?hits_min=010', {}, ['hits_min']],
		['/?hits_max=2147483648', {}, ['hits_max']],
		// Ends that cross drop the range.
		['/?words_min=10&words_max=9&kudos_min=1', { kudos: { min: 1 } }, ['words_min', 'words_max']],
		['/?revised_from=2025-02-30&revised_to=2025-1-2', {}, ['revised_from', 'revised_to']],
		['/?published_from=2023-02-29&published_to=20250102', {}, ['published_from', 'published_to']],
		['/?revised_from=2025-03-01&revised_to=2025-02-28', {}, ['revised_from', 'revised_to']],
		['/?status=x&words_min=y&language=%00', {}, ['language', 'status', 'words_min']]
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

	it('writes the ranges, language and statuses after the rest', () => {
		expect(
			workQueryHref(at('/'), {
				published: { from: '2024-01-01' },
				revised: { to: '2025-12-31' },
				bookmarks: { min: 0 },
				words: { min: 100, max: 2000 },
				statuses: ['hidden', 'ok'],
				language: 'Lorem Ipsum',
				complete: true
			})
		).toBe(
			'/?complete=1&language=Lorem+Ipsum&status=hidden&status=ok&words_min=100&words_max=2000&bookmarks_min=0&revised_to=2025-12-31&published_from=2024-01-01'
		);
	});

	it('replaces the ranges and statuses the URL had', () => {
		expect(workQueryHref(at('/?words_min=1&status=ok&revised_to=2025-01-01'), { kudos: { max: 5 } })).toBe(
			'/?kudos_max=5'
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
			single_chapter: true,
			language: 'Lorem',
			statuses: ['restricted', 'unrevealed'],
			words: { min: 0, max: 10 },
			comments: { max: 4 },
			revised: { from: '2020-01-01', to: '2020-12-31' },
			published: { from: '2019-06-30' }
		};
		expect(parseWorkQuery(at(workQueryHref(at('/'), query)))).toEqual({ query, dropped: [] });
	});
});

describe('countRange', () => {
	it.each<[number | undefined, number | undefined, unknown]>([
		[undefined, undefined, undefined],
		[0, undefined, { min: 0 }],
		[undefined, 0, { max: 0 }],
		[5, 5, { min: 5, max: 5 }],
		[6, 5, null]
	])('%s to %s', (min, max, want) => {
		expect(countRange(min, max)).toEqual(want);
	});
});

describe('dateRange', () => {
	it.each<[string | undefined, string | undefined, unknown]>([
		[undefined, undefined, undefined],
		['', '', undefined],
		['2025-01-02', '', { from: '2025-01-02' }],
		[undefined, '2025-01-02', { to: '2025-01-02' }],
		['2025-01-02', '2025-01-02', { from: '2025-01-02', to: '2025-01-02' }],
		['2025-01-03', '2025-01-02', null]
	])('%s to %s', (from, to, want) => {
		expect(dateRange(from, to)).toEqual(want);
	});
});

describe('isDate', () => {
	it.each(['2025-01-02', '2024-02-29', '0000-01-01', '9999-12-31'])('takes %s', (raw) => {
		expect(isDate(raw)).toBe(true);
	});

	it.each(['', '2025-1-2', '2025-13-01', '2025-00-10', '2025-02-29', '2025-04-31', '25-01-02', '2025-01-02T00:00'])(
		'refuses %j',
		(raw) => {
			expect(isDate(raw)).toBe(false);
		}
	);
});

describe('languageProblem', () => {
	it.each(['English', '中文-普通话 國語', 'x'.repeat(100)])('takes %j', (language) => {
		expect(languageProblem(language)).toBeUndefined();
	});

	it.each(['', 'x'.repeat(101), 'lorem\tipsum', 'lorem \ud800'])('refuses %j', (language) => {
		expect(languageProblem(language)).toBeDefined();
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
		[{ sort: 'words', exclude_tag_ids: [1] }, true],
		[{ language: 'Lorem' }, true],
		[{ statuses: ['ok'] }, true],
		[{ words: { max: 10 } }, true],
		[{ published: { from: '2025-01-01' } }, true]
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
