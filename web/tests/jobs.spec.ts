import type { Locator, Page } from '@playwright/test';

import { expect, problems, type Server, test } from './fixtures';
import { signIn } from './signin';

// The jobs pages (docs/part4-ui.md Part 4b stage 15b), over the seed's jobs
// (internal/e2eseed/sources.go): five of the active source (one in each job state, a retry
// waiting its turn among them), a queued backfill of the paused source, a cancelled poll of the
// stopped one, a done poll of the done one, a done tag info job of no source and five source
// adds (one queued, two done, two failed; stage 16b), also of no source. ui-server runs
// no scheduler, so all of it stays as seeded. Each test signs the `jobs` account in with its own
// recovery code.

/** Signs in and starts collecting what the page logs: from here on there must be nothing. */
async function signedIn(page: Page, server: Server, code: number): Promise<string[]> {
	await signIn(page, server.accounts.jobs, { recoveryCode: code });
	return problems(page);
}

/** The value shown for `name` in a page's name and value list. */
function field(page: Page, name: string): Locator {
	return page.locator(`dl.fields dt:text-is("${name}") + dd`);
}

/** The jobs table's row for the job whose target reads `target` ("work 1602"). */
function jobRow(page: Page, target: string): Locator {
	return page.getByRole('table', { name: 'Jobs' }).getByRole('row').filter({ hasText: target });
}

/** The jobs table's data rows. */
function jobRows(page: Page): Locator {
	return page.getByRole('table', { name: 'Jobs' }).locator('tbody tr');
}

function failedLoad(status: number): string {
	return expect.stringMatching(
		new RegExp(`^console error: Failed to load resource: .* ${String(status)}`)
	) as unknown as string;
}

test('the status page opens the jobs: a queue count, all jobs and one job', async ({ page, server }) => {
	const seen = await signedIn(page, server, 0);
	await page.goto('/status');
	const queue = page.getByRole('table', { name: 'Job queue' });
	await queue.getByRole('link', { name: '2 queued backfill jobs' }).click();
	await expect(page).toHaveURL('/jobs?state=queued&kind=backfill');
	await expect(page).toHaveTitle('Jobs · ao3mirror');
	const browse = page.getByRole('navigation', { name: 'Browse' });
	await expect(browse.getByRole('link', { name: 'Status' })).toHaveAttribute('aria-current', 'page');
	await expect(page.getByLabel('State')).toHaveValue('queued');
	await expect(page.getByLabel('Kind')).toHaveValue('backfill');
	await expect(page.getByText('2 jobs.')).toBeVisible();
	await expect(page.getByText('In queue order: the next to run first.')).toBeVisible();
	await expect(jobRows(page)).toHaveCount(2);
	await expect(page.getByRole('table', { name: 'Jobs' }).getByRole('columnheader')).toHaveText([
		'Job',
		'Kind',
		'Target',
		'Source',
		'State',
		'Attempts',
		'Created',
		'Finished',
		'Last error'
	]);

	await page.goBack();
	await page.getByRole('link', { name: 'All failed jobs' }).click();
	await expect(page).toHaveURL('/jobs?state=failed');
	await expect(jobRows(page)).toHaveCount(3);
	await page.goBack();
	await page.getByRole('link', { name: 'All jobs', exact: true }).click();
	await expect(page).toHaveURL('/jobs');
	await expect(page.getByText('14 jobs.')).toBeVisible();
	await expect(page.getByText('Newest first.')).toBeVisible();

	// The failed job, from its ID.
	await jobRow(page, 'work 1501').getByRole('link').first().click();
	await expect(page).toHaveURL(/\/jobs\/\d+$/);
	const id = new URL(page.url()).pathname.split('/').pop() ?? '';
	await expect(page).toHaveTitle(`Job ${id} · ao3mirror`);
	await expect(page.getByRole('heading', { name: `Job ${id}`, level: 1 })).toBeVisible();
	await expect(field(page, 'State')).toHaveText('Failed');
	await expect(field(page, 'Kind')).toHaveText('Work fetch');
	// Never fetched, so the mirror has no page for it.
	await expect(field(page, 'Target')).toHaveText('work 1501');
	await expect(field(page, 'Target').getByRole('link')).toHaveCount(0);
	await expect(field(page, 'Source')).toHaveText('Tag: Fixture Fandom (its jobs)');
	await expect(field(page, 'Started')).toHaveText(/ago \(/);
	await expect(field(page, 'Finished')).toHaveText(/ago \(/);
	await expect(field(page, 'Waits until')).toHaveCount(0);
	await expect(field(page, 'Last error')).toHaveText('not_found: fixture failure');
	await field(page, 'Source').getByRole('link', { name: 'Tag: Fixture Fandom' }).click();
	await expect(page).toHaveURL(`/sources/${String(server.sources.active)}`);
	expect(seen).toEqual([]);
});

test('filtering jobs by state, kind and source, Back, and Clear filters', async ({ page, server }) => {
	const seen = await signedIn(page, server, 1);
	await page.goto('/jobs');
	await expect(page.getByText('14 jobs.')).toBeVisible();

	await page.getByLabel('State').selectOption({ label: 'Done' });
	await page.getByLabel('Kind').selectOption({ label: 'Poll' });
	const req = page.waitForRequest((r) => new URL(r.url()).pathname === '/api/v1/jobs');
	await page.getByRole('button', { name: 'Filter jobs' }).click();
	const params = new URL((await req).url()).searchParams;
	expect(params.get('state')).toBe('done');
	expect(params.get('kind')).toBe('poll');
	await expect(page).toHaveURL('/jobs?state=done&kind=poll');
	await expect(page.getByText('2 jobs.')).toBeVisible();

	// One source's jobs: named, and without the source column.
	await page.getByLabel('State').selectOption({ label: 'Any' });
	await page.getByLabel('Kind').selectOption({ label: 'Any' });
	await page.getByLabel('Source ID').fill(String(server.sources.active));
	await page.getByRole('button', { name: 'Filter jobs' }).click();
	await expect(page).toHaveURL(`/jobs?source_id=${String(server.sources.active)}`);
	await expect(page.getByText('Jobs of Tag: Fixture Fandom')).toBeVisible();
	await expect(page.getByText('5 jobs.')).toBeVisible();
	await expect(page.getByRole('table', { name: 'Jobs' }).getByRole('columnheader', { name: 'Source' })).toHaveCount(0);

	// Back shows the earlier filters again.
	await page.goBack();
	await expect(page).toHaveURL('/jobs?state=done&kind=poll');
	await expect(page.getByLabel('State')).toHaveValue('done');
	await expect(page.getByLabel('Source ID')).toHaveValue('');
	await expect(page.getByText('2 jobs.')).toBeVisible();

	// A source ID that isn't one is never sent.
	let sent = 0;
	page.on('request', (r) => {
		if (new URL(r.url()).pathname === '/api/v1/jobs') {
			sent++;
		}
	});
	await page.getByLabel('Source ID').fill('abc');
	await page.getByRole('button', { name: 'Filter jobs' }).click();
	await expect(page.getByRole('alert')).toHaveText('A source ID is a whole number from 1 up.');
	await expect(page.getByLabel('Source ID')).toBeFocused();
	await expect(page).toHaveURL('/jobs?state=done&kind=poll');
	expect(sent).toBe(0);

	await page.getByRole('link', { name: 'Clear filters' }).click();
	await expect(page).toHaveURL('/jobs');
	await expect(page.getByText('14 jobs.')).toBeVisible();
	await expect(page.getByRole('link', { name: 'Clear filters' })).toHaveCount(0);
	expect(seen).toEqual([]);
});

test('a job waiting to retry, a tag info job, a fetched work and a 404', async ({ page, server }) => {
	const seen = await signedIn(page, server, 2);
	await page.goto('/jobs');

	await jobRow(page, 'work 1602').getByRole('link').first().click();
	await expect(field(page, 'State')).toHaveText('Queued');
	await expect(field(page, 'Attempts')).toHaveText('1 of 5');
	// The seed puts the retry 30 minutes after the server started; time has passed since.
	await expect(field(page, 'Waits until')).toHaveText(/^in (30|29|28) minutes \(/);
	await expect(field(page, 'Finished')).toHaveText('Not yet');
	await expect(field(page, 'Last error')).toHaveText('rate_limited: fixture retry');
	await field(page, 'Source').getByRole('link', { name: 'its jobs' }).click();
	await expect(page).toHaveURL(`/jobs?source_id=${String(server.sources.active)}`);

	await page.goto('/jobs?kind=tag_info');
	await jobRow(page, 'tag 1').getByRole('link').first().click();
	await expect(field(page, 'Source')).toHaveText('None');
	await expect(field(page, 'Priority')).toHaveText(/^\d+ \(lower runs first\)$/);
	await expect(field(page, 'Target').getByRole('link', { name: 'Tag 1' })).toHaveAttribute('href', '/tags/1');

	// A done work fetch links the work (the seed has none: the answer is mocked).
	const work = server.works[0] ?? 0;
	await page.route(
		(url) => url.pathname === '/api/v1/jobs/77',
		(route) =>
			route.fulfill({
				json: { id: 77, kind: 'work', target: work, priority: 3, state: 'done', attempts: 1, max_attempts: 5 }
			})
	);
	await page.goto('/jobs/77');
	await expect(field(page, 'Created')).toHaveText('');
	await expect(field(page, 'Target').getByRole('link', { name: `Work ${String(work)}` })).toHaveAttribute(
		'href',
		`/works/${String(work)}`
	);

	await page.goto('/jobs/999999');
	await expect(page.getByRole('alert')).toHaveText('The mirror has no such job.');
	expect(seen).toEqual([failedLoad(404)]);
});

test('jobs: unusable filters, a source the mirror lacks, paging, and from a source', async ({ page, server }) => {
	const seen = await signedIn(page, server, 3);

	await page.goto('/jobs?state=stuck&kind=poll&source_id=0');
	await expect(page).toHaveURL('/jobs?kind=poll');
	await expect(page.getByRole('status')).toHaveText(
		"Left out filters this link had that can't be used: state, source_id."
	);
	await expect(page.getByText('3 jobs.')).toBeVisible();

	await page.goto('/jobs?source_id=999999');
	await expect(page.getByText('Jobs of Source 999999 (not in your mirror)')).toBeVisible();
	await expect(page.getByText('No jobs match these filters.')).toBeVisible();

	await page.route(
		(url) => url.pathname === '/api/v1/jobs',
		async (route) => {
			const res = await route.fetch();
			await route.fulfill({ response: res, json: { ...((await res.json()) as object), total: 120 } });
		}
	);
	await page.goto('/jobs?state=done');
	await expect(page.getByText('120 jobs, page 1 of 3.')).toBeVisible();
	const next = page.waitForRequest((req) => new URL(req.url()).pathname === '/api/v1/jobs');
	await page.getByRole('link', { name: 'Next' }).click();
	const params = new URL((await next).url()).searchParams;
	expect(params.get('page')).toBe('2');
	expect(params.get('state')).toBe('done');
	await expect(page).toHaveURL('/jobs?state=done&page=2');

	// A source with more jobs than its page shows links them all.
	await page.goto(`/sources/${String(server.sources.active)}`);
	await page.getByRole('link', { name: 'All its jobs' }).click();
	await expect(page).toHaveURL(`/jobs?source_id=${String(server.sources.active)}`);
	await expect(page.getByText('Jobs of Tag: Fixture Fandom')).toBeVisible();
	expect(seen).toEqual([failedLoad(404)]);
});
