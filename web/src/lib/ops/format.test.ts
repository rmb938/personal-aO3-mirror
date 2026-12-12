import { describe, expect, it } from 'vitest';

import {
	backfillText,
	bytesText,
	countsText,
	durationText,
	jobErrorText,
	jobTargetText,
	mirroredText,
	orderText,
	parseDuration,
	partialSeriesText,
	queueRows,
	relativeTime,
	requestsTodayText,
	sourceTitle
} from './format';

describe('sourceTitle', () => {
	it('names a listing source by its target', () => {
		expect(sourceTitle({ kind: 'tag', target: 'Fixture Fandom' })).toBe('Tag: Fixture Fandom');
		expect(sourceTitle({ kind: 'user_bookmarks', target: 'fixture_author' })).toBe('Bookmarks: fixture_author');
	});

	it('names a series or work source by its ID', () => {
		expect(sourceTitle({ kind: 'work', target: '1003', target_id: 1003 })).toBe('Work 1003');
		expect(sourceTitle({ kind: 'series', target: '2001', target_id: 2001 })).toBe('Series 2001');
	});
});

describe('mirroredText', () => {
	it("counts against AO3's total, or ? before it is known", () => {
		expect(mirroredText({ fetched_works: 2, total_works: 1200 })).toBe('2 of 1,200 works mirrored');
		expect(mirroredText({ fetched_works: 1, total_works: 1 })).toBe('1 of 1 work mirrored');
		expect(mirroredText({ fetched_works: 0, total_works: null })).toBe('0 of ? works mirrored');
	});
});

describe('orderText', () => {
	it("names AO3's sort and the direction", () => {
		expect(orderText('kudos_desc')).toBe('Kudos, descending');
		expect(orderText('revised_asc')).toBe('Date updated, ascending');
		expect(orderText('created_desc')).toBe('Date posted, descending');
	});
});

describe('backfillText', () => {
	it('is empty without a cursor', () => {
		expect(backfillText(undefined)).toEqual([]);
	});

	it('gives the next page and order', () => {
		expect(backfillText({ next_page: 3, order: 'kudos_desc' })).toEqual([
			'Next listing page: 3',
			'order Kudos, descending'
		]);
		expect(backfillText({ next_page: 0 })).toEqual(['Listing walk done']);
	});

	it('gives the window, rescan, parser block and retry', () => {
		const ts = '2026-12-01T10:00:00Z';
		const out = backfillText(
			{
				next_page: 7,
				window_start_on: '2024-01-01',
				window_end_on: '2024-06-30',
				rescan: true,
				rescan_started_at: ts,
				blocked_parser: 12,
				retry_at: ts
			},
			'en-US'
		);
		expect(out).toEqual([
			'Next listing page: 7',
			'works updated 2024-01-01 to 2024-06-30',
			expect.stringMatching(/^rescanning since .*2026/),
			"stopped: parser version 12 couldn't read the next page",
			expect.stringMatching(/^the next page is tried again at .*2026/)
		]);
	});
});

describe('partialSeriesText', () => {
	it('names the missing parts and unfetched works', () => {
		expect(partialSeriesText({ mirrored: 2, works_total: 4, missing_positions: [4], missing_work_ids: [1501] })).toBe(
			'2 of 4 works mirrored; missing part 4; not fetched yet: work 1501'
		);
		expect(
			partialSeriesText({ mirrored: 1, works_total: 5, missing_positions: [2, 3], missing_work_ids: [7, 8] })
		).toBe('1 of 5 works mirrored; missing parts 2, 3; not fetched yet: works 7, 8');
		expect(partialSeriesText({ mirrored: 3, works_total: 4, missing_positions: [], missing_work_ids: [] })).toBe(
			'3 of 4 works mirrored'
		);
	});
});

describe('requestsTodayText', () => {
	it('gives the budget when there is one', () => {
		expect(requestsTodayText({ day_count: 37, daily_budget: 2000 })).toBe('37 of a daily budget of 2,000');
		expect(requestsTodayText({ day_count: 1500, daily_budget: 0 })).toBe('1,500');
	});
});

describe('queueRows', () => {
	it('makes a row per kind, with 0 for the states it lacks', () => {
		expect(
			queueRows([
				{ kind: 'backfill', state: 'queued', count: 2 },
				{ kind: 'work', state: 'failed', count: 1 },
				{ kind: 'work', state: 'queued', count: 4 }
			])
		).toEqual([
			{ kind: 'backfill', counts: { queued: 2, running: 0, done: 0, failed: 0, cancelled: 0 } },
			{ kind: 'work', counts: { queued: 4, running: 0, done: 0, failed: 1, cancelled: 0 } }
		]);
		expect(queueRows([])).toEqual([]);
	});
});

describe('jobTargetText', () => {
	it("names the target by the job's kind", () => {
		expect(jobTargetText({ kind: 'backfill', target: 3 })).toBe('page 3');
		expect(jobTargetText({ kind: 'work', target: 1601 })).toBe('work 1601');
		expect(jobTargetText({ kind: 'tag_info', target: 9 })).toBe('tag 9');
		expect(jobTargetText({ kind: 'source_add', target: 4 })).toBe('add 4');
	});
});

describe('jobErrorText', () => {
	it('joins the parts there are', () => {
		expect(jobErrorText('not_found', 'fixture detail')).toBe('not_found: fixture detail');
		expect(jobErrorText('panic', undefined)).toBe('panic');
		expect(jobErrorText(undefined, 'only detail')).toBe('only detail');
		expect(jobErrorText(undefined, undefined)).toBe('');
	});
});

describe('countsText', () => {
	it('lists the counts in order, underscores as spaces', () => {
		const items = [
			{ class: 'ok', count: 1200 },
			{ class: 'not_found', count: 1 }
		];
		expect(countsText(items, (i) => i.class)).toBe('1,200 ok, 1 not found');
	});

	it('takes the names to use', () => {
		expect(
			countsText(
				[{ state: 'done_backfill', count: 2 }],
				(i) => i.state,
				() => 'done'
			)
		).toBe('2 done');
	});

	it('says None for none', () => {
		expect(countsText([], () => '')).toBe('None');
	});
});

describe('parseDuration', () => {
	it("reads Go's duration strings", () => {
		expect(parseDuration('6h0m0s')).toBe(6 * 3_600_000);
		expect(parseDuration('1.5s')).toBe(1500);
		expect(parseDuration('250ms')).toBe(250);
		expect(parseDuration('1m30s')).toBe(90_000);
		expect(parseDuration('0s')).toBe(0);
	});

	it('refuses anything else', () => {
		expect(parseDuration('')).toBeUndefined();
		expect(parseDuration('6 hours')).toBeUndefined();
		expect(parseDuration('6h0m0sx')).toBeUndefined();
		expect(parseDuration('x6h')).toBeUndefined();
	});
});

describe('durationText', () => {
	it('says it in words', () => {
		expect(durationText('6h0m0s')).toBe('6 hours');
		expect(durationText('24h0m0s')).toBe('1 day');
		expect(durationText('36h0m0s')).toBe('1 day 12 hours');
		expect(durationText('1h30m0s')).toBe('1 hour 30 minutes');
		expect(durationText('10s')).toBe('10 seconds');
		expect(durationText('1s')).toBe('1 second');
		expect(durationText('1.5s')).toBe('1.5 seconds');
		expect(durationText('0s')).toBe('0 seconds');
	});

	it('shows an unparsable value as it came', () => {
		expect(durationText('soon')).toBe('soon');
	});
});

describe('relativeTime', () => {
	const now = Date.parse('2026-12-11T12:00:00Z');

	it('picks the largest unit', () => {
		expect(relativeTime('2026-12-11T09:00:00Z', now, 'en-US')).toBe('3 hours ago');
		expect(relativeTime('2026-12-11T12:05:00Z', now, 'en-US')).toBe('in 5 minutes');
		expect(relativeTime('2026-12-13T12:00:00Z', now, 'en-US')).toBe('in 2 days');
		expect(relativeTime('2026-12-11T11:59:30Z', now, 'en-US')).toBe('30 seconds ago');
		expect(relativeTime('2026-12-11T12:00:00Z', now, 'en-US')).toBe('now');
	});

	it('shows an unparsable value as it came', () => {
		expect(relativeTime('later', now)).toBe('later');
	});
});

describe('bytesText', () => {
	it('uses powers of 1000', () => {
		expect(bytesText(900)).toBe('900 B');
		expect(bytesText(52_000)).toBe('52 kB');
		expect(bytesText(1_234_567)).toBe('1.2 MB');
		expect(bytesText(3_000_000_000)).toBe('3 GB');
	});
});
