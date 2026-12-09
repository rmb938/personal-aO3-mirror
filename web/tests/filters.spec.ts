import type { Page, Request } from '@playwright/test';

import { expect, problems, type Server, test } from './fixtures';
import { signIn } from './signin';

// Sorting and filtering works lists (docs/part4-ui.md Part 4b stage 14a): the "Sort and filter"
// panel, the URL that holds its state, and the GET or QUERY route behind it. The seed's works,
// by words: Anonymous 800 (complete, one chapter), One-Shot 1500 (complete, one chapter),
// Hostile 2100 (complete, two chapters), Chaptered 4200 (in progress). Each test signs the
// `filters` account in with its own recovery code.

/** Signs in and starts collecting what the page logs: from here on there must be nothing. */
async function signedIn(page: Page, server: Server, code: number): Promise<string[]> {
	await signIn(page, server.accounts.filters, { recoveryCode: code });
	return problems(page);
}

/** The titles of the blurbs shown, in order. */
function titles(page: Page) {
	return page.getByRole('article').getByRole('heading', { level: 2 });
}

/** Waits for the next works-list request to `path`, by method. */
function worksRequest(page: Page, method: 'GET' | 'QUERY', path = '/api/v1/works'): Promise<Request> {
	return page.waitForRequest((req) => req.method() === method && new URL(req.url()).pathname === path);
}

function filters(page: Page) {
	return page.getByRole('form', { name: 'Sort and filter' });
}

test('a sort alone goes through GET, and Back returns to the default order', async ({ page, server }) => {
	const seen = await signedIn(page, server, 0);
	const panel = filters(page);
	await expect(panel.getByLabel('Sort by')).toHaveValue('revised');
	await expect(panel.getByLabel('Direction')).toHaveValue('desc');
	// Best match ranks by search text, so it needs some.
	await expect(panel.getByRole('option', { name: 'Best Match' })).toBeDisabled();

	await panel.getByLabel('Sort by').selectOption('words');
	await panel.getByLabel('Direction').selectOption('asc');
	const req = worksRequest(page, 'GET');
	await panel.getByRole('button', { name: 'Sort and filter' }).click();
	const params = new URL((await req).url()).searchParams;
	expect(params.get('sort')).toBe('words');
	expect(params.get('direction')).toBe('asc');
	await expect(page).toHaveURL('/?sort=words&direction=asc');
	await expect(titles(page)).toHaveText([
		/Fixture Work Anonymous/,
		/Fixture Work One-Shot/,
		/Fixture Work Hostile/,
		/Fixture Work Chaptered/
	]);

	await page.goBack();
	await expect(page).toHaveURL('/');
	await expect(panel.getByLabel('Sort by')).toHaveValue('revised');
	await expect(panel.getByLabel('Direction')).toHaveValue('desc');
	expect(seen).toEqual([]);
});

test('a new sort shows its own default direction', async ({ page, server }) => {
	const seen = await signedIn(page, server, 1);
	const panel = filters(page);
	await panel.getByLabel('Sort by').selectOption('title');
	await expect(panel.getByLabel('Direction')).toHaveValue('asc');
	// The default isn't written to the URL.
	await panel.getByRole('button', { name: 'Sort and filter' }).click();
	await expect(page).toHaveURL('/?sort=title');
	expect(seen).toEqual([]);
});

test('filters go through QUERY, and Clear filters lists everything again', async ({ page, server }) => {
	const seen = await signedIn(page, server, 2);
	const panel = filters(page);
	await expect(panel.getByRole('link', { name: 'Clear filters' })).toHaveCount(0);
	await panel.getByLabel('Complete works only').check();
	await panel.getByLabel('Only single-chapter works').check();
	const req = worksRequest(page, 'QUERY');
	await panel.getByRole('button', { name: 'Sort and filter' }).click();
	expect((await req).postDataJSON()).toEqual({ complete: true, single_chapter: true });
	await expect(page).toHaveURL('/?complete=1&single_chapter=1');
	await expect(page.getByText('2 works', { exact: true })).toBeVisible();
	await expect(titles(page)).toHaveCount(2);

	// Nothing matches: the list says so, not that nothing is mirrored.
	await panel.getByLabel('Works in progress only').check();
	await panel.getByRole('button', { name: 'Sort and filter' }).click();
	await expect(page).toHaveURL('/?complete=0&single_chapter=1');
	await expect(page.getByText('No mirrored work matches these filters.')).toBeVisible();

	await panel.getByRole('link', { name: 'Clear filters' }).click();
	await expect(page).toHaveURL('/');
	await expect(titles(page)).toHaveCount(server.works.length);
	await expect(panel.getByLabel('All works').first()).toBeChecked();
	await expect(panel.getByLabel('Only single-chapter works')).not.toBeChecked();
	expect(seen).toEqual([]);
});

test('search within results ranks by best match, and refuses text the API would', async ({ page, server }) => {
	const seen = await signedIn(page, server, 3);
	const panel = filters(page);
	const search = panel.getByLabel('Search within results');

	// Only words to leave out: nothing to look for.
	await search.fill('-lorem');
	await panel.getByRole('button', { name: 'Sort and filter' }).click();
	await expect(panel.getByRole('alert')).toContainText('not only ones to leave out');
	await expect(search).toBeFocused();
	await expect(page).toHaveURL('/');

	await search.fill('Hostile');
	// With search text the default sort is best match.
	await expect(panel.getByLabel('Sort by')).toHaveValue('best_match');
	const req = worksRequest(page, 'QUERY');
	await panel.getByRole('button', { name: 'Sort and filter' }).click();
	expect((await req).postDataJSON()).toEqual({ q: 'Hostile' });
	await expect(page).toHaveURL('/?q=Hostile');
	await expect(titles(page)).toHaveText([/Fixture Work Hostile/]);
	await expect(panel.getByRole('alert')).toHaveCount(0);
	expect(seen).toEqual([]);
});

test("a link's unusable filters are left out, and the URL says so", async ({ page, server }) => {
	const seen = await signedIn(page, server, 4);
	await page.goto('/?sort=popularity&complete=1&direction=sideways');
	await expect(page).toHaveURL('/?complete=1');
	await expect(page.getByRole('status')).toHaveText(
		"Left out filters this link had that can't be used: sort, direction."
	);
	await expect(filters(page).getByLabel('Complete works only')).toBeChecked();
	await expect(titles(page)).toHaveCount(3);
	// The note is about that link: the next list doesn't repeat it.
	await filters(page).getByRole('link', { name: 'Clear filters' }).click();
	await expect(page.getByRole('status')).toHaveCount(0);
	expect(seen).toEqual([]);
});

test("a tag's works filter through the tag's QUERY route, a page at a time", async ({ page, server }) => {
	const seen = await signedIn(page, server, 5);
	const id = server.tags['Fixture Fandom'];
	if (id === undefined) {
		throw new Error('the seed has no Fixture Fandom tag');
	}
	const path = `/api/v1/tags/${String(id)}/works`;
	// Say 45 works match: three pages of 20.
	await page.route(
		(url) => url.pathname === path,
		async (route) => {
			const res = await route.fetch();
			await route.fulfill({ response: res, json: { ...((await res.json()) as object), total: 45 } });
		}
	);
	await page.goto(`/tags/${String(id)}`);
	await filters(page).getByLabel('Complete works only').check();
	const first = worksRequest(page, 'QUERY', path);
	await filters(page).getByRole('button', { name: 'Sort and filter' }).click();
	expect(new URL((await first).url()).searchParams.get('page')).toBe('1');
	await expect(page.getByText('45 works, page 1 of 3')).toBeVisible();

	// The pager keeps the filter, and the QUERY route gets the page.
	const second = worksRequest(page, 'QUERY', path);
	await page.getByRole('link', { name: 'Older →' }).click();
	const req = await second;
	expect(new URL(req.url()).searchParams.get('page')).toBe('2');
	expect(req.postDataJSON()).toEqual({ complete: true });
	await expect(page).toHaveURL(`/tags/${String(id)}?complete=1&page=2`);
	await expect(page.getByText('45 works, page 2 of 3')).toBeVisible();
	expect(seen).toEqual([]);
});

test('searching too fast says how long to wait', async ({ page, server }) => {
	const seen = await signedIn(page, server, 6);
	await page.route(
		(url) => url.pathname === '/api/v1/works',
		async (route) => {
			if (route.request().method() !== 'QUERY') {
				await route.fallback();
				return;
			}
			await route.fulfill({
				status: 429,
				headers: { 'Retry-After': '5' },
				contentType: 'application/problem+json',
				json: {
					type: 'https://github.com/rmb938/personal-aO3-mirror/blob/main/docs/api/problems.md#rate-limited',
					title: 'Too many requests',
					status: 429
				}
			});
		}
	);
	await page.goto('/?complete=1');
	await expect(page.getByRole('alert')).toHaveText('Searching too fast. Try again in 5 seconds.');
	expect(seen).toEqual([failedLoad(429)]);
});

test('on a phone the panel opens from its button', async ({ page, server }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	const seen = await signedIn(page, server, 7);
	const button = page.getByRole('button', { name: 'Filters' });
	await expect(button).toHaveAttribute('aria-expanded', 'false');
	await expect(filters(page)).toBeHidden();
	await button.click();
	await expect(button).toHaveAttribute('aria-expanded', 'true');
	await filters(page).getByLabel('Exclude crossovers').check();
	await filters(page).getByRole('button', { name: 'Sort and filter' }).click();
	await expect(page).toHaveURL('/?crossover=0');
	// Submitting shuts it, so the list is in view.
	await expect(filters(page)).toBeHidden();
	expect(seen).toEqual([]);
});

function failedLoad(status: number): string {
	return expect.stringMatching(
		new RegExp(`^console error: Failed to load resource: .* ${String(status)}`)
	) as unknown as string;
}
