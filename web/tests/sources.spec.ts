import type { Locator, Page } from '@playwright/test';

import { expect, problems, type Server, test } from './fixtures';
import { signIn } from './signin';

// The status and sources pages (docs/part4-ui.md Part 4b stage 15a), over the seed's scraper
// state (internal/e2eseed/sources.go): a stopped daemon, five sources (one in each state), their
// jobs (the active source has one in each job state), a tag info job and three AO3 requests.
// ui-server runs no scheduler, so all of it stays as seeded. Each test signs the `sources`
// account in with its own recovery code.

/** Signs in and starts collecting what the page logs: from here on there must be nothing. */
async function signedIn(page: Page, server: Server, code: number): Promise<string[]> {
	await signIn(page, server.accounts.sources, { recoveryCode: code });
	return problems(page);
}

/** The status page's line saying whether the daemon runs. */
function daemonState(page: Page): Locator {
	return page.getByRole('region', { name: 'Daemon' }).getByRole('paragraph').first();
}

/** The value shown for `name` in a page's name and value list. */
function field(page: Page, name: string): Locator {
	return page.locator(`dl.fields dt:text-is("${name}") + dd`);
}

/** A table row's cells, found by its first cell's text (a row header or a data cell). */
function rowCells(table: Locator, first: string | RegExp): Locator {
	return table
		.getByRole('row')
		.filter({
			has: table
				.page()
				.getByRole('rowheader', { name: first })
				.or(table.page().getByRole('cell', { name: first }))
		})
		.getByRole('cell');
}

function failedLoad(status: number): string {
	return expect.stringMatching(
		new RegExp(`^console error: Failed to load resource: .* ${String(status)}`)
	) as unknown as string;
}

test('the header opens Status: the daemon, the mirror, the queue, requests and failures', async ({ page, server }) => {
	const seen = await signedIn(page, server, 0);
	const browse = page.getByRole('navigation', { name: 'Browse' });
	await browse.getByRole('link', { name: 'Status' }).click();
	await expect(page).toHaveURL('/status');
	await expect(page).toHaveTitle('Status · ao3mirror');
	await expect(browse.getByRole('link', { name: 'Status' })).toHaveAttribute('aria-current', 'page');

	// A daemon that stopped cleanly.
	await expect(daemonState(page)).toHaveText('Not running');
	await expect(field(page, 'Process ID')).toHaveText('4242');
	await expect(field(page, 'Phase')).toHaveText('Stopped');
	await expect(field(page, 'Request interval')).toHaveText('10 seconds');
	await expect(field(page, 'Circuit breaker')).toHaveText('Closed');
	await expect(field(page, 'Requests today')).toHaveText('37 of a daily budget of 2,000');
	await expect(field(page, 'Current job')).toHaveCount(0);

	await expect(field(page, 'Series')).toHaveText('1');
	await expect(field(page, 'Images')).toHaveText(/^2 ok, 1 queued \(.* stored\)$/);

	// The queue: a row per kind, a column per state.
	const queue = page.getByRole('table', { name: 'Job queue' });
	await expect(queue.getByRole('columnheader')).toHaveText([
		'Kind',
		'Queued',
		'Running',
		'Done',
		'Failed',
		'Cancelled'
	]);
	await expect(rowCells(queue, 'Backfill')).toHaveText(['2', '0', '0', '0', '0']);
	await expect(rowCells(queue, 'Poll')).toHaveText(['0', '0', '2', '0', '1']);
	await expect(rowCells(queue, 'Source add')).toHaveText(['1', '0', '2', '2', '0']);
	await expect(rowCells(queue, 'Tag info')).toHaveText(['0', '0', '1', '0', '0']);
	await expect(rowCells(queue, 'Work fetch')).toHaveText(['1', '1', '0', '1', '0']);

	await expect(field(page, 'Last hour')).toHaveText('3');
	await expect(field(page, 'Last 24 hours by outcome')).toHaveText('1 not found, 1 ok, 1 rate limited');
	await expect(
		page.getByText('1 active, 1 cancelled, 1 backfill done, 1 paused, 1 waiting for confirmation.')
	).toBeVisible();

	// The series that isn't a source.
	await expect(page.getByRole('listitem').filter({ hasText: 'Series 2001' })).toHaveText(
		'Series 2001: 2 of 4 works mirrored; missing parts 2, 4; not fetched yet: work 1501'
	);

	// The two failed requests, newest first, and the failed jobs: the work fetch and two source
	// adds.
	const errors = page.getByRole('table', { name: 'Recent request errors' });
	await expect(errors.getByRole('row')).toHaveCount(3);
	await expect(errors.getByRole('row').nth(1).getByRole('cell').nth(1)).toHaveText('404');
	await expect(errors.getByRole('row').nth(2).getByRole('cell').nth(1)).toHaveText('429');
	const failed = page.getByRole('table', { name: 'Recent failed jobs' });
	await expect(failed.getByRole('row')).toHaveCount(4);
	await expect(rowCells(failed, 'Work fetch').nth(2)).toHaveText('work 1501');
	await expect(failed.getByRole('cell', { name: 'not_found: fixture failure' })).toBeVisible();

	// The failed job's source, then the partial series.
	await failed.getByRole('link', { name: `Source ${String(server.sources.active)}` }).click();
	await expect(page).toHaveURL(`/sources/${String(server.sources.active)}`);
	await expect(page.getByRole('heading', { name: 'Tag: Fixture Fandom', level: 1 })).toBeVisible();
	await expect(browse.getByRole('link', { name: 'Sources' })).toHaveAttribute('aria-current', 'page');
	await page.goBack();
	await page.getByRole('link', { name: 'Series 2001' }).click();
	await expect(page.getByRole('heading', { name: 'Fixture Series Partial', level: 1 })).toBeVisible();
	await page.goBack();
	await page.getByRole('link', { name: 'All sources' }).click();
	await expect(page).toHaveURL('/sources');
	expect(seen).toEqual([]);
});

test('Status: a running daemon, one that never ran, and a failed load', async ({ page, server }) => {
	const seen = await signedIn(page, server, 1);
	const soon = new Date(Date.now() + 90_000).toISOString();
	let daemon: object = {};
	let fail = false;
	await page.route(
		(url) => url.pathname === '/api/v1/status',
		async (route) => {
			if (fail) {
				await route.fulfill({
					status: 500,
					contentType: 'application/problem+json',
					json: { status: 500, title: 'Boom' }
				});
				return;
			}
			const res = await route.fetch();
			const body = (await res.json()) as { daemon: object };
			await route.fulfill({ response: res, json: { ...body, daemon } });
		}
	);

	daemon = {
		running: true,
		heartbeat_at: new Date().toISOString(),
		pid: 77,
		phase: 'running',
		current_job: 12,
		waiting_until_at: soon,
		pacer: {
			interval: '15s',
			slow_factor: 2,
			consec_fails: 3,
			breaker_open: true,
			day_count: 5,
			daily_budget: 0,
			backoff_until_at: soon
		}
	};
	await page.goto('/status');
	await expect(daemonState(page)).toHaveText('Running');
	await expect(field(page, 'Phase')).toHaveText('Running a job');
	await expect(field(page, 'Current job').getByRole('link', { name: 'Job 12' })).toHaveAttribute('href', '/jobs/12');
	await expect(field(page, 'Next request slot')).toHaveText(/^in \d+ minutes? \(/);
	await expect(field(page, 'Request interval')).toHaveText('15 seconds, slowed ×2.00');
	await expect(field(page, 'Failures in a row')).toHaveText('3');
	await expect(field(page, 'Circuit breaker')).toHaveText('Open: requests are paused');
	await expect(field(page, 'Backing off until')).toHaveText(/^in \d+ minutes? \(/);
	await expect(field(page, 'Requests today')).toHaveText('5');

	daemon = { running: false, pacer: { ...(daemon as { pacer: object }).pacer } };
	await page.getByRole('button', { name: 'Reload' }).click();
	await expect(page.getByText('The daemon has never run. Start it with ao3mirror run.')).toBeVisible();
	await expect(field(page, 'Phase')).toHaveCount(0);

	fail = true;
	await page.reload();
	await expect(page.getByRole('alert')).toBeVisible();
	fail = false;
	await page.getByRole('button', { name: 'Try again' }).click();
	await expect(page.getByRole('heading', { name: 'Daemon', level: 2 })).toBeVisible();
	expect(seen).toEqual([failedLoad(500)]);
});

test('the header opens Sources: each source, and the active one in full with its jobs', async ({ page, server }) => {
	const seen = await signedIn(page, server, 2);
	const browse = page.getByRole('navigation', { name: 'Browse' });
	await browse.getByRole('link', { name: 'Sources' }).click();
	await expect(page).toHaveURL('/sources');
	await expect(page).toHaveTitle('Sources · ao3mirror');
	await expect(browse.getByRole('link', { name: 'Sources' })).toHaveAttribute('aria-current', 'page');
	await expect(page.getByText('5 sources', { exact: true })).toBeVisible();

	const table = page.getByRole('table', { name: 'Sources' });
	await expect(table.getByRole('columnheader')).toHaveText([
		'Source',
		'State',
		'Mirrored',
		'On AO3',
		'Next poll',
		'Last error'
	]);
	await expect(rowCells(table, /^Tag: Fixture Fandom/)).toHaveText([
		'Tag: Fixture Fandom (1 filter)',
		'Active',
		'3',
		'120',
		'in 5 hours',
		'unexpected_response: fixture listing error'
	]);
	await expect(rowCells(table, /^User: fixture_author/).nth(1)).toHaveText('Waiting for confirmation');
	await expect(rowCells(table, /^Collection: fixture_collection/).nth(1)).toHaveText('Paused');
	await expect(rowCells(table, /^Bookmarks: fixture_author/)).toHaveText([
		'Bookmarks: fixture_author',
		'Cancelled',
		'0',
		'?',
		'',
		''
	]);
	await expect(rowCells(table, /^Work 1003/).nth(1)).toHaveText('Backfill done');

	await table.getByRole('link', { name: 'Tag: Fixture Fandom' }).click();
	await expect(page).toHaveURL(`/sources/${String(server.sources.active)}`);
	await expect(page).toHaveTitle('Tag: Fixture Fandom · ao3mirror');
	await expect(field(page, 'State')).toHaveText('Active');
	await expect(field(page, 'Kind')).toHaveText('Tag');
	await expect(field(page, 'Target')).toHaveText('Fixture Fandom');
	await expect(field(page, 'Filters')).toHaveText('work_search[complete]: T');
	await expect(field(page, 'AO3 path')).toHaveText('/tags/Fixture Fandom/works');
	await expect(field(page, 'Works')).toHaveText('3 of 120 works mirrored; 3 listed so far');
	await expect(page.getByRole('progressbar', { name: 'Works mirrored' })).toHaveAttribute('value', '3');
	await expect(field(page, 'Estimated requests')).toHaveText('132');
	await expect(field(page, 'Backfill')).toHaveText('Next listing page: 3; order Kudos, descending');
	await expect(field(page, 'Polls every')).toHaveText('6 hours');
	await expect(field(page, 'Priority')).toHaveText('5');
	await expect(field(page, 'Last poll')).toHaveText(/^1 hour ago \(/);
	await expect(field(page, 'Next poll')).toHaveText(/^in 5 hours \(/);
	await expect(field(page, 'Backfill done')).toHaveText('Not yet');
	await expect(field(page, 'Last error')).toHaveText('unexpected_response: fixture listing error');

	// Its five jobs, newest first, without a source column.
	const jobs = page.getByRole('table', { name: 'Recent jobs' });
	await expect(jobs.getByRole('columnheader')).toHaveText([
		'Job',
		'Kind',
		'Target',
		'State',
		'Attempts',
		'Created',
		'Finished',
		'Last error'
	]);
	await expect(jobs.getByRole('row')).toHaveCount(6);
	await expect(jobs.getByRole('row').filter({ hasText: 'page 3' })).toHaveCount(1);
	const retry = jobs.getByRole('row').filter({ hasText: 'work 1602' }).getByRole('cell');
	// The seed puts the retry 30 minutes after the server started; time has passed since.
	await expect(retry.nth(3)).toHaveText(/^Queued \(next try in (30|29|28) minutes\)$/);
	await expect(retry.nth(4)).toHaveText('1 of 5');
	await expect(retry.nth(7)).toHaveText('rate_limited: fixture retry');
	const running = jobs.getByRole('row').filter({ hasText: 'work 1601' }).getByRole('cell');
	await expect(running.nth(3)).toHaveText('Running');
	expect(seen).toEqual([]);
});

test('a source waiting for confirmation, a work source, more jobs than shown, and a 404', async ({ page, server }) => {
	const seen = await signedIn(page, server, 3);
	await page.goto(`/sources/${String(server.sources.pending)}`);
	await expect(page.getByRole('heading', { name: 'User: fixture_author', level: 1 })).toBeVisible();
	await expect(page.getByRole('status')).toHaveText(
		`This source is waiting for confirmation: it lists 6,000 works, about 6,300 AO3 requests. To start it, run ao3mirror source confirm ${String(server.sources.pending)}.`
	);
	await expect(field(page, 'Filters')).toHaveText('None');
	await expect(page.getByText('This source has no jobs.')).toBeVisible();

	await page.goto(`/sources/${String(server.sources.done)}`);
	await expect(page.getByRole('heading', { name: 'Work 1003', level: 1 })).toBeVisible();
	await expect(page.getByRole('status')).toHaveCount(0);
	await expect(field(page, 'Backfill')).toHaveText('Listing walk done; order Kudos, descending');
	await expect(field(page, 'Backfill done')).toHaveText(/ago \(/);
	await expect(field(page, 'Works')).toHaveText('1 of 1 work mirrored; 1 listed so far');

	// More jobs than the page shows.
	await page.route(
		(url) => url.pathname === '/api/v1/jobs',
		async (route) => {
			const res = await route.fetch();
			await route.fulfill({ response: res, json: { ...((await res.json()) as object), total: 45 } });
		}
	);
	await page.reload();
	await expect(page.getByText('The 1 most recent of 45 jobs.')).toBeVisible();

	await field(page, 'Target').getByRole('link', { name: 'Work 1003' }).click();
	await expect(page).toHaveURL('/works/1003');

	await page.goto('/sources/999999');
	await expect(page.getByRole('alert')).toHaveText('The mirror has no such source.');
	await expect(page).toHaveTitle('Source · ao3mirror');
	expect(seen).toEqual([failedLoad(404)]);
});

test('Sources: a page at a time', async ({ page, server }) => {
	const seen = await signedIn(page, server, 4);
	await page.route(
		(url) => url.pathname === '/api/v1/sources',
		async (route) => {
			const res = await route.fetch();
			await route.fulfill({ response: res, json: { ...((await res.json()) as object), total: 120 } });
		}
	);
	await page.goto('/sources');
	await expect(page.getByText('120 sources', { exact: true })).toBeVisible();
	const next = page.waitForRequest((req) => new URL(req.url()).pathname === '/api/v1/sources');
	await page.getByRole('link', { name: 'Next' }).click();
	expect(new URL((await next).url()).searchParams.get('page')).toBe('2');
	await expect(page).toHaveURL('/sources?page=2');
	expect(seen).toEqual([]);
});
