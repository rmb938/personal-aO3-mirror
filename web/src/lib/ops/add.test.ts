import { describe, expect, it } from 'vitest';

import { type AddForm, addFinished, addRequest, fieldErrors, formErrors, locationSourceId, mirrorHref } from './add.ts';

const blank: AddForm = { url: '', order: '', priority: null, poll: '' };

describe('addRequest', () => {
	it('leaves blank options to the server', () => {
		expect(addRequest({ ...blank, url: '  https://archiveofourown.org/works/1  ' })).toEqual({
			url: 'https://archiveofourown.org/works/1'
		});
		expect(addRequest({ ...blank, url: 'u', priority: 0, poll: '  ' })).toEqual({ url: 'u' });
	});

	it('sends the options set', () => {
		expect(addRequest({ url: 'u', order: 'kudos_desc', priority: -5, poll: ' 6h ' })).toEqual({
			url: 'u',
			order: 'kudos_desc',
			priority: -5,
			poll_interval: '6h'
		});
	});
});

describe('formErrors', () => {
	it('passes what the API can read', () => {
		expect(formErrors({ url: 'x', order: '', priority: -1000, poll: '1h30m' })).toEqual({});
		expect(formErrors({ url: 'x', order: '', priority: null, poll: ' ' })).toEqual({});
	});

	it('refuses an empty link, a priority not whole or out of range, and a poll interval not a duration', () => {
		expect(formErrors({ url: ' ', order: '', priority: 1.5, poll: 'soon' })).toEqual({
			url: 'Paste an AO3 link.',
			priority: 'Use a whole number from -1000 to 1000.',
			poll_interval: 'Use a duration such as 6h, 90m or 1h30m.'
		});
		expect(formErrors({ url: 'x', order: '', priority: 1001, poll: '' })).toHaveProperty('priority');
	});
});

describe('fieldErrors', () => {
	const problem = (errors: unknown) => ({ type: 'x#validation-error', errors });

	it('maps each member to its first detail', () => {
		expect(
			fieldErrors(
				problem([
					{ pointer: '/url', detail: 'hint one' },
					{ pointer: '/url', detail: 'hint two' },
					{ pointer: '/poll_interval', detail: 'too short' },
					{ pointer: '/priority', detail: 'out of range' },
					{ pointer: '/order', detail: 'must be one of' }
				])
			)
		).toEqual({ url: 'hint one', poll_interval: 'too short', priority: 'out of range', order: 'must be one of' });
	});

	it.each([
		['no problem', null],
		['no errors', { type: 'x' }],
		['errors not a list', problem('x')],
		['unknown member', problem([{ pointer: '/confirm', detail: 'admin only' }])],
		['a parameter', problem([{ parameter: 'url', detail: 'x' }])],
		['no slash', problem([{ pointer: 'url', detail: 'x' }])],
		['a nested pointer', problem([{ pointer: '/url/0', detail: 'x' }])],
		['a detail not text', problem([{ pointer: '/url', detail: 1 }])]
	])('ignores %s', (_, data) => {
		expect(fieldErrors(data)).toEqual({});
	});
});

describe('locationSourceId', () => {
	it('reads the source ID', () => {
		expect(locationSourceId('/api/v1/sources/42')).toBe(42);
	});

	it.each([null, '', '/api/v1/sources/0', '/api/v1/sources/01', '/api/v1/source-adds/4', '/api/v1/sources/4/x'])(
		'refuses %s',
		(loc) => {
			expect(locationSourceId(loc)).toBeUndefined();
		}
	);

	it('refuses an ID past the safe integers', () => {
		expect(locationSourceId('/api/v1/sources/9999999999999999')).toBeUndefined();
	});
});

describe('addFinished', () => {
	it.each([
		['queued', false],
		['running', false],
		['done', true],
		['failed', true],
		['cancelled', true]
	] as const)('%s: %s', (state, want) => {
		expect(addFinished(state)).toBe(want);
	});
});

describe('mirrorHref', () => {
	it('escapes the URL', () => {
		expect(mirrorHref('/sources/new', 'https://archiveofourown.org/tags/A & B/works?x=1')).toBe(
			'/sources/new?url=https%3A%2F%2Farchiveofourown.org%2Ftags%2FA+%26+B%2Fworks%3Fx%3D1'
		);
	});
});
