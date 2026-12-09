import { describe, expect, it } from 'vitest';

import { tagSort, tagSortHref } from './sort.ts';

const at = (path: string) => new URL(path, 'https://mirror.test');

describe('tagSort', () => {
	it.each([
		['/media/5', 'name'],
		['/media/5?sort=uses', 'uses'],
		['/media/5?sort=name', 'name'],
		['/media/5?sort=USES', 'name'],
		['/media/5?sort=created_at', 'name'],
		['/media/5?sort=', 'name']
	])('%s sorts by %s', (path, want) => {
		expect(tagSort(at(path))).toBe(want);
	});
});

describe('tagSortHref', () => {
	it('sets uses and goes back to page 1', () => {
		expect(tagSortHref(at('/media/5?page=3'), 'uses')).toBe('/media/5?sort=uses');
	});

	it('drops the param for name, keeping the others', () => {
		expect(tagSortHref(at('/tags?q=x&sort=uses&page=2'), 'name')).toBe('/tags?q=x');
	});

	it('gives the bare path when nothing is left', () => {
		expect(tagSortHref(at('/media/5?sort=uses'), 'name')).toBe('/media/5');
	});
});
