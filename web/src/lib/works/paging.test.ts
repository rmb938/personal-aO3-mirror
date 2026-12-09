import { describe, expect, it } from 'vitest';

import { currentPage, pageCount, pageHref } from './paging.ts';

const at = (path: string) => new URL(path, 'https://mirror.test');

describe('currentPage', () => {
	it.each([
		['/', 1],
		['/?page=3', 3],
		['/?page=0', 1],
		['/?page=-2', 1],
		['/?page=2.5', 1],
		['/?page=x', 1],
		['/?page=', 1],
		['/?page=99999999999999999', 1]
	])('%s is page %i', (path, want) => {
		expect(currentPage(at(path))).toBe(want);
	});
});

describe('pageCount', () => {
	it.each([
		[0, 1],
		[1, 1],
		[20, 1],
		[21, 2],
		[45, 3]
	])('%i items fill %i pages of 20', (total, want) => {
		expect(pageCount(total, 20)).toBe(want);
	});
});

describe('pageHref', () => {
	it('sets the page and drops it for page 1', () => {
		expect(pageHref(at('/'), 2)).toBe('/?page=2');
		expect(pageHref(at('/?page=2'), 1)).toBe('/');
		expect(pageHref(at('/tags/7?page=3'), 4)).toBe('/tags/7?page=4');
	});

	it('keeps the other params in their order', () => {
		expect(pageHref(at('/?q=a+b&page=2&tag=3&tag=4'), 3)).toBe('/?q=a+b&page=3&tag=3&tag=4');
		expect(pageHref(at('/?sort=words&page=2'), 1)).toBe('/?sort=words');
		expect(pageHref(at('/?sort=words'), 2)).toBe('/?sort=words&page=2');
	});

	it('leaves out the fragment', () => {
		expect(pageHref(at('/?page=2#top'), 3)).toBe('/?page=3');
	});
});
