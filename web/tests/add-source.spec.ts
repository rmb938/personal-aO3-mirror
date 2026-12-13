import type { Locator, Page, Route } from '@playwright/test';

import { expect, problems, type Server, test } from './fixtures';
import { signIn } from './signin';

// Adding a source (docs/part4-ui.md Part 4b stage 16b): /sources/new, /source-adds/[job_id] and
// the "Mirror this on AO3" links. The seed has a source add in each state
// (internal/e2eseed/sources.go). Answers that would add a source or queue a job are mocked: the
// other specs count the seeded sources and jobs, and run alongside. The refusals (a bad link, a
// source that exists) and every seeded add are the real server's. Each test signs the
// `add_sources` account in with its own recovery code.

/** Signs in and starts collecting what the page logs: from here on there must be nothing. */
async function signedIn(page: Page, server: Server, code: number): Promise<string[]> {
	await signIn(page, server.accounts.add_sources, { recoveryCode: code });
	return problems(page);
}

/** The value shown for `name` in a page's name and value list. */
function field(page: Page, name: string): Locator {
	return page.locator(`dl.fields dt:text-is("${name}") + dd`);
}

function failedLoad(status: number): string {
	return expect.stringMatching(
		new RegExp(`^console error: Failed to load resource: .* ${String(status)}`)
	) as unknown as string;
}

const isAdd = (url: URL) => url.pathname === '/api/v1/sources';

test('the sources page opens the add page; a link that is no source is refused under its box', async ({
	page,
	server
}) => {
	const seen = await signedIn(page, server, 0);
	await page.goto('/sources');
	await page.getByRole('link', { name: 'Add a source' }).click();
	await expect(page).toHaveURL('/sources/new');
	await expect(page).toHaveTitle('Add a source · ao3mirror');
	const browse = page.getByRole('navigation', { name: 'Browse' });
	await expect(browse.getByRole('link', { name: 'Sources' })).toHaveAttribute('aria-current', 'page');
	const link = page.getByLabel('AO3 link', { exact: true });
	const poll = page.getByLabel('Check for updates every');
	await expect(poll).toBeHidden(); // under More options

	// Caught before sending: no link, and options the API couldn't read.
	let sent = 0;
	page.on('request', (r) => {
		if (isAdd(new URL(r.url()))) {
			sent++;
		}
	});
	await page.getByRole('button', { name: 'Mirror it' }).click();
	await expect(link).toBeFocused();
	await expect(page.getByText('Paste an AO3 link.')).toBeVisible();
	await link.fill('https://archiveofourown.org/works/1');
	await page.getByText('More options').click();
	await poll.fill('soon');
	await page.getByRole('button', { name: 'Mirror it' }).click();
	await expect(poll).toBeFocused();
	await expect(page.getByText('Use a duration such as 6h, 90m or 1h30m.')).toBeVisible();
	expect(sent).toBe(0);

	// The API's refusals, each under its box: a link to another site, and an interval too short.
	await link.fill('https://example.com/fixture');
	await poll.fill('5m');
	await page.getByText('More options').click(); // shut: the answer opens it again
	await expect(poll).toBeHidden();
	await page.getByRole('button', { name: 'Mirror it' }).click();
	await expect(link).toBeFocused();
	await expect(link).toHaveAttribute('aria-invalid', 'true');
	await expect(page.getByText('use an archiveofourown.org or ao3.org URL, or a path starting with /')).toBeVisible();
	await expect(poll).toBeVisible();
	await expect(page.getByText('must be omitted or a duration from 10m0s to 720h0m0s')).toBeVisible();
	expect(sent).toBe(1);
	expect(seen).toEqual([failedLoad(422)]);
});

test('a source that already exists is linked', async ({ page, server }) => {
	const seen = await signedIn(page, server, 1);
	await page.goto('/sources/new');
	// The done source mirrors this work.
	await page
		.getByLabel('AO3 link', { exact: true })
		.fill(`https://archiveofourown.org/works/${String(server.works[2])}`);
	await page.getByRole('button', { name: 'Mirror it' }).click();
	await expect(page.getByRole('status')).toContainText('That is already a source.');
	await page.getByRole('link', { name: `See source ${String(server.sources.done)}` }).click();
	await expect(page).toHaveURL(`/sources/${String(server.sources.done)}`);
	expect(seen).toEqual([failedLoad(409)]);
});

test('a single work opens its page, or its source until it is mirrored', async ({ page, server }) => {
	const seen = await signedIn(page, server, 2);
	const work = server.works[0] ?? 0;
	let fetched = 1;
	const bodies: unknown[] = [];
	await page.route(isAdd, (route: Route) => {
		bodies.push(route.request().postDataJSON());
		return route.fulfill({
			status: 201,
			headers: { Location: `/api/v1/sources/${String(server.sources.done)}` },
			json: {
				source: { id: server.sources.done, kind: 'work', target_id: work, fetched_works: fetched },
				blurbs: 0,
				estimate: {}
			}
		});
	});

	await page.goto('/sources/new');
	await page.getByLabel('AO3 link', { exact: true }).fill(` https://archiveofourown.org/works/${String(work)} `);
	await page.getByText('More options').click();
	await page.getByLabel('Backfill order').selectOption({ label: 'Kudos, descending' });
	await page.getByLabel('Priority').fill('-5');
	await page.getByLabel('Check for updates every').fill('12h');
	await page.getByRole('button', { name: 'Mirror it' }).click();
	// The work page, which goes on to its first chapter: wait for where it settles.
	await expect(page).toHaveURL(`/works/${String(work)}/chapters/1`);
	expect(bodies).toEqual([
		{
			url: `https://archiveofourown.org/works/${String(work)}`,
			order: 'kudos_desc',
			priority: -5,
			poll_interval: '12h'
		}
	]);

	fetched = 0;
	await page.goto('/sources/new');
	await page.getByLabel('AO3 link', { exact: true }).fill(`https://archiveofourown.org/works/${String(work)}`);
	await page.getByRole('button', { name: 'Mirror it' }).click();
	await expect(page).toHaveURL(`/sources/${String(server.sources.done)}`);
	expect(bodies[1]).toEqual({ url: `https://archiveofourown.org/works/${String(work)}` });
	expect(seen).toEqual([]);
});

test('a listing opens where its add stands, checked until it is done', async ({ page, server }) => {
	const seen = await signedIn(page, server, 3);
	const job = server.source_adds.queued;
	await page.route(isAdd, (route: Route) =>
		route.fulfill({
			status: 202,
			headers: { Location: `/api/v1/source-adds/${String(job)}` },
			json: { job_id: job, created: true }
		})
	);
	// The real queued add first, then running, then done (the seeded done add's answer).
	let checks = 0;
	await page.route(
		(url) => url.pathname === `/api/v1/source-adds/${String(job)}`,
		async (route: Route) => {
			checks++;
			if (checks === 1) {
				await route.continue();
			} else if (checks === 2) {
				await route.fulfill({ json: { job_id: job, state: 'running' } });
			} else {
				const done = new URL(route.request().url());
				done.pathname = `/api/v1/source-adds/${String(server.source_adds.done)}`;
				const res = await route.fetch({ url: done.toString() });
				await route.fulfill({ response: res, json: { ...((await res.json()) as object), job_id: job } });
			}
		}
	);
	await page.clock.install();

	await page.goto('/sources/new');
	await page.getByLabel('AO3 link', { exact: true }).fill('https://archiveofourown.org/tags/Fixture Fandom/works');
	await page.getByRole('button', { name: 'Mirror it' }).click();
	await expect(page).toHaveURL(`/source-adds/${String(job)}`);
	await expect(page).toHaveTitle('Adding a source · ao3mirror');
	const browse = page.getByRole('navigation', { name: 'Browse' });
	await expect(browse.getByRole('link', { name: 'Sources' })).toHaveAttribute('aria-current', 'page');
	await expect(page.getByText("Waiting for the mirror's daemon to fetch the listing's first page.")).toBeVisible();
	await expect(page.getByRole('link', { name: `job ${String(job)}` })).toHaveAttribute('href', `/jobs/${String(job)}`);

	await page.clock.runFor(3000);
	await expect(page.getByText("Fetching the listing's first page from AO3…")).toBeVisible();
	await page.clock.runFor(3000);
	await expect(page.getByText('Added Tag: Fixture Fandom.')).toBeVisible();
	await expect(field(page, 'State')).toHaveText('Active');
	await expect(field(page, 'Works on AO3')).toHaveText('120');
	await expect(field(page, 'Listed so far')).toHaveText('20 from the first page');
	await expect(field(page, 'AO3 requests')).toHaveText('About 105: 5 more listing pages and 100 works');
	await expect(field(page, 'Time')).toHaveText('About 17 minutes 30 seconds');
	await expect(field(page, 'Disk')).toHaveText('About 105 MB');
	// Done: no more checks.
	await page.clock.runFor(10_000);
	expect(checks).toBe(3);
	await page.getByRole('link', { name: 'Tag: Fixture Fandom' }).click();
	await expect(page).toHaveURL(`/sources/${String(server.sources.active)}`);
	expect(seen).toEqual([]);
});

test('the seeded adds: waiting for confirmation, already a source, failed, already queued', async ({
	page,
	server
}) => {
	const seen = await signedIn(page, server, 4);

	await page.goto(`/source-adds/${String(server.source_adds.confirm)}`);
	await expect(page.getByRole('status')).toHaveText(
		'This source is waiting for confirmation: it lists 6,000 works, about 6,279 AO3 requests. ' +
			`To start it, run ao3mirror source confirm ${String(server.sources.pending)}.`
	);
	await expect(field(page, 'State')).toHaveText('Waiting for confirmation');
	await expect(field(page, 'Disk')).toHaveText('About 6.4 GB');

	await page.goto(`/source-adds/${String(server.source_adds.exists)}`);
	await expect(page.getByText('That is already a source:')).toBeVisible();
	await page.getByRole('link', { name: `source ${String(server.sources.active)}` }).click();
	await expect(page).toHaveURL(`/sources/${String(server.sources.active)}`);

	await page.goto(`/source-adds/${String(server.source_adds.failed)}`);
	await expect(page.getByRole('alert')).toHaveText("The source couldn't be added: not_found.");

	await page.goto(`/source-adds/${String(server.source_adds.queued)}?already=1`);
	await expect(page.getByRole('status')).toHaveText(
		'The same source was already being added: this is that add, and the options you just chose were not used.'
	);

	await page.goto('/source-adds/999999');
	await expect(page.getByRole('alert')).toHaveText('The mirror has no such source add.');
	expect(seen).toEqual([failedLoad(404)]);
});

test('an add refused for going too fast says when to try again', async ({ page, server }) => {
	const seen = await signedIn(page, server, 5);
	await page.route(isAdd, (route: Route) =>
		route.fulfill({
			status: 429,
			headers: { 'Retry-After': '30' },
			contentType: 'application/problem+json',
			json: { type: 'https://example.test/problems.md#rate-limited', title: 'Too Many Requests', status: 429 }
		})
	);
	await page.goto('/sources/new');
	await page.getByLabel('AO3 link', { exact: true }).fill('https://archiveofourown.org/works/1');
	await page.getByRole('button', { name: 'Mirror it' }).click();
	await expect(page.getByRole('alert')).toHaveText('Too many tries. Try again in 30 seconds.');
	expect(seen).toEqual([failedLoad(429)]);
});

test('"Mirror this on AO3" fills in the add page', async ({ page, server }) => {
	const seen = await signedIn(page, server, 6);
	const link = page.getByLabel('AO3 link', { exact: true });

	await page.goto(`/tags/${String(server.tags['Fixture Fandom'])}`);
	await page.getByRole('link', { name: 'Mirror this on AO3' }).click();
	await expect(page).toHaveURL(/^[^?]*\/sources\/new\?url=/);
	await expect(link).toHaveValue(/^https:\/\/archiveofourown\.org\/tags\/.+\/works$/);
	await expect(link).toHaveValue(new URL(page.url()).searchParams.get('url') ?? '');

	await page.goto(`/series/${String(server.series[0])}`);
	await page.getByRole('link', { name: 'Mirror this on AO3' }).click();
	await expect(link).toHaveValue(`https://archiveofourown.org/series/${String(server.series[0])}`);

	// The creator and collection pages, from a work's byline and collections.
	await page.goto(`/works/${String(server.works[3])}`);
	await page.locator('dl.meta').getByRole('link', { name: 'Fixture Collection' }).click();
	await page.getByRole('link', { name: 'Mirror this on AO3' }).click();
	await expect(link).toHaveValue(/^https:\/\/archiveofourown\.org\/collections\/fixture_collection(\/works)?$/);
	await page.goto('/');
	await page
		.getByRole('article', { name: 'Fixture Work Chaptered' })
		.getByRole('link', { name: 'fixture_author' })
		.click();
	await expect(page).toHaveURL(/\/creators\/\d+$/);
	await page.getByRole('link', { name: 'Mirror this on AO3' }).click();
	await expect(link).toHaveValue(
		/^https:\/\/archiveofourown\.org\/users\/fixture_author\/pseuds\/fixture_author(\/works)?$/
	);
	expect(seen).toEqual([]);
});
