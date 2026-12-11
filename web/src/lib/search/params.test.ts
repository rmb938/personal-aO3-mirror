import { describe, expect, it } from 'vitest';

import { droppedNotice, hrefWith, isOneOf, ParamReader, withoutParams } from './params.ts';

const at = (path: string) => new URL(path, 'https://mirror.test');

describe('ParamReader', () => {
	const digits = (raw: string) => /^[0-9]+$/.test(raw);

	it('reads one value, leaving out an absent or empty one', () => {
		const r = new ParamReader(at('/?a=1&b='));
		expect(r.one('a', digits)).toBe('1');
		expect(r.one('b', digits)).toBeUndefined();
		expect(r.one('c', digits)).toBeUndefined();
		expect(r.dropped).toEqual([]);
	});

	it('drops a value that is repeated or not usable', () => {
		const r = new ParamReader(at('/?a=1&a=2&b=x'));
		expect(r.one('a', digits)).toBeUndefined();
		expect(r.one('b', digits)).toBeUndefined();
		expect(r.dropped).toEqual(['a', 'b']);
	});

	const parse = (raw: string) => (digits(raw) ? Number(raw) : undefined);

	it('reads a list whole, ignoring empty values', () => {
		const r = new ParamReader(at('/?n=3&n=&n=1&m='));
		expect(r.list('n', parse, 2)).toEqual([3, 1]);
		expect(r.list('m', parse, 2)).toBeUndefined();
		expect(r.dropped).toEqual([]);
	});

	it.each([
		['a value that does not parse', '/?n=1&n=x'],
		['a repeat', '/?n=1&n=1'],
		['too many', '/?n=1&n=2&n=3']
	])('drops a list with %s', (_, path) => {
		const r = new ParamReader(at(path));
		expect(r.list('n', parse, 2)).toBeUndefined();
		expect(r.dropped).toEqual(['n']);
	});
});

describe('hrefWith', () => {
	it('sets the named params in order, keeps the rest and goes back to page 1', () => {
		expect(hrefWith(at('/tags?b=old&page=3&other=x'), ['a', 'b', 'c'], { a: ['2', '1'], b: 'new', c: '' })).toBe(
			'/tags?other=x&a=2&a=1&b=new'
		);
	});

	it('leaves out the query string when nothing is set', () => {
		expect(hrefWith(at('/tags?a=1&page=2'), ['a'], { a: undefined })).toBe('/tags');
	});
});

describe('withoutParams', () => {
	it('removes the named params and keeps the rest', () => {
		expect(withoutParams(at('/?sort=x&page=2&complete=y'), ['sort', 'complete'])).toBe('/?page=2');
		expect(withoutParams(at('/creators/3?sort=x'), ['sort'])).toBe('/creators/3');
	});
});

describe('droppedNotice', () => {
	it('names the params', () => {
		expect(droppedNotice(['sort', 'type'])).toBe("Left out filters this link had that can't be used: sort, type.");
	});
});

describe('isOneOf', () => {
	it('takes only the listed values', () => {
		expect(isOneOf(['a', 'b'], 'b')).toBe(true);
		expect(isOneOf(['a', 'b'], 'B')).toBe(false);
	});
});
