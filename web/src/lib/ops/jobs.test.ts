import { describe, expect, it } from 'vitest';

import { type JobFilter, jobFilterHref, jobsHref, parseJobFilter } from './jobs.ts';

const at = (path: string) => new URL(path, 'https://mirror.test');

describe('parseJobFilter', () => {
	it.each<[string, JobFilter]>([
		['/jobs', {}],
		['/jobs?page=3&state=&kind=', {}],
		['/jobs?state=failed', { state: 'failed' }],
		['/jobs?kind=tag_info&source_id=12', { kind: 'tag_info', source_id: 12 }],
		['/jobs?state=queued&kind=work&source_id=1', { state: 'queued', kind: 'work', source_id: 1 }]
	])('reads %s', (path, filter) => {
		expect(parseJobFilter(at(path))).toEqual({ filter, dropped: [] });
	});

	it('drops what the API would refuse', () => {
		expect(parseJobFilter(at('/jobs?state=stuck&kind=work&kind=poll&source_id=0'))).toEqual({
			filter: {},
			dropped: ['state', 'kind', 'source_id']
		});
	});

	it.each(['-1', '1.5', '01', 'x', '99999999999999999'])('drops source_id=%s', (raw) => {
		expect(parseJobFilter(at(`/jobs?source_id=${raw}`))).toEqual({ filter: {}, dropped: ['source_id'] });
	});
});

describe('jobFilterHref', () => {
	it('writes the filters in order, keeps other params and goes back to page 1', () => {
		expect(jobFilterHref(at('/jobs?page=4&other=x&state=done'), { source_id: 7, kind: 'poll', state: 'queued' })).toBe(
			'/jobs?other=x&state=queued&kind=poll&source_id=7'
		);
	});

	it('clears them', () => {
		expect(jobFilterHref(at('/jobs?state=done&kind=poll&source_id=7&page=2'), {})).toBe('/jobs');
	});

	it('round-trips through parseJobFilter', () => {
		const filter: JobFilter = { state: 'running', kind: 'source_add', source_id: 42 };
		expect(parseJobFilter(at(jobFilterHref(at('/jobs'), filter))).filter).toEqual(filter);
	});
});

describe('jobsHref', () => {
	it('links the list with only the filter', () => {
		expect(jobsHref('/base/jobs', { state: 'failed' })).toBe('/base/jobs?state=failed');
		expect(jobsHref('/jobs', {})).toBe('/jobs');
	});
});
