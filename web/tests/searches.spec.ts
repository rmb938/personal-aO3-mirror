import type { Page, Request } from '@playwright/test';

import { expect, problems, type Server, test } from './fixtures';
import { signIn } from './signin';

// The tag and creator search pages (docs/part4-ui.md Part 4b stage 14d), over the seed's tags
// (Fixture Fandom on all 4 works and Fixture Sub Fandom on 1, both canonical fandoms; Fixture
// Character A canonical, on 1; the other work tags unread) and creators (fixture_author on 3 works,
// fixture_pseud of the login fixture_coauthor on 1). Each test signs the `searches` account in
// with its own recovery code.

/** Signs in and starts collecting what the page logs: from here on there must be nothing. */
async function signedIn(page: Page, server: Server, code: number): Promise<string[]> {
	await signIn(page, server.accounts.searches, { recoveryCode: code });
	return problems(page);
}

function query(page: Page, path: string): Promise<Request> {
	return page.waitForRequest((req) => req.method() === 'QUERY' && new URL(req.url()).pathname === path);
}

function results(page: Page) {
	return page.getByRole('list', { name: 'Results' }).getByRole('listitem');
}

function failedLoad(status: number): string {
	return expect.stringMatching(
		new RegExp(`^console error: Failed to load resource: .* ${String(status)}`)
	) as unknown as string;
}

test('the header opens Tags: search by name, type and status, sort by uses, and Back', async ({ page, server }) => {
	const seen = await signedIn(page, server, 0);
	const browse = page.getByRole('navigation', { name: 'Browse' });
	let req = query(page, '/api/v1/tags');
	await browse.getByRole('link', { name: 'Tags' }).click();
	await expect(page).toHaveURL('/tags');
	await expect(page).toHaveTitle('Tags · ao3mirror');
	await expect(browse.getByRole('link', { name: 'Tags' })).toHaveAttribute('aria-current', 'page');
	// With nothing set, every stored tag by name.
	expect((await req).postDataJSON()).toEqual({});
	await expect(results(page).first()).toBeVisible();

	const form = page.getByRole('form', { name: 'Search tags' });
	await form.getByLabel('Tag name').fill('  fixture  ');
	await form.getByRole('group', { name: 'Types' }).getByLabel('Fandom', { exact: true }).check();
	await form.getByRole('group', { name: 'Types' }).getByLabel('Character', { exact: true }).check();
	await form.getByRole('group', { name: 'Wrangling status' }).getByLabel('Canonical', { exact: true }).check();
	req = query(page, '/api/v1/tags');
	await form.getByRole('button', { name: 'Search tags' }).click();
	expect((await req).postDataJSON()).toEqual({ name: 'fixture', types: ['Fandom', 'Character'], canonical: true });
	await expect(page).toHaveURL('/tags?name=fixture&type=Fandom&type=Character&canonical=1');
	await expect(page.getByText('3 tags', { exact: true })).toBeVisible();
	await expect(results(page)).toHaveText([
		'Character: Fixture Character A (1)',
		'Fandom: Fixture Fandom (4)',
		'Fandom: Fixture Sub Fandom (1)'
	]);

	// By uses: the direction follows the sort until chosen, and its default stays out of the URL.
	await form.getByLabel('Sort by').selectOption('Uses');
	await expect(form.getByLabel('Direction')).toHaveValue('desc');
	await form.getByLabel('Direction').selectOption('Ascending');
	req = query(page, '/api/v1/tags');
	await form.getByRole('button', { name: 'Search tags' }).click();
	expect((await req).postDataJSON()).toEqual({
		name: 'fixture',
		types: ['Fandom', 'Character'],
		canonical: true,
		sort: 'uses',
		direction: 'asc'
	});
	await expect(page).toHaveURL('/tags?name=fixture&type=Fandom&type=Character&canonical=1&sort=uses&direction=asc');
	await expect(results(page)).toHaveText([
		/Fixture Character A \(1\)/,
		/Fixture Sub Fandom \(1\)/,
		/Fixture Fandom \(4\)/
	]);

	await page.goBack();
	await expect(form.getByLabel('Sort by')).toHaveValue('name');
	await expect(form.getByLabel('Direction')).toHaveValue('asc');
	await expect(form.getByLabel('Tag name')).toHaveValue('fixture');

	await page.getByRole('link', { name: 'Fixture Sub Fandom' }).click();
	await expect(page.getByRole('heading', { name: 'Fixture Sub Fandom', level: 1 })).toBeVisible();
	await expect(browse.getByRole('link', { name: 'Tags' })).toHaveAttribute('aria-current', 'page');
	expect(seen).toEqual([]);
});

test('Clear search goes back to every tag, and a name the API would refuse is never sent', async ({ page, server }) => {
	const seen = await signedIn(page, server, 1);
	await page.goto('/tags?name=fixture&canonical=0');
	const form = page.getByRole('form', { name: 'Search tags' });
	await expect(form.getByRole('group', { name: 'Wrangling status' }).getByLabel('Not canonical')).toBeChecked();
	await form.getByRole('link', { name: 'Clear search' }).click();
	await expect(page).toHaveURL('/tags');
	await expect(form.getByLabel('Tag name')).toHaveValue('');
	await expect(form.getByRole('link', { name: 'Clear search' })).toHaveCount(0);

	let sent = false;
	page.on('request', (req) => {
		if (req.method() === 'QUERY') {
			sent = true;
		}
	});
	await form.getByLabel('Tag name').fill(Array.from({ length: 17 }, () => 'w').join(' '));
	await form.getByRole('button', { name: 'Search tags' }).click();
	await expect(form.getByRole('alert')).toHaveText('A tag name to look for must have 1 to 16 words.');
	await expect(form.getByLabel('Tag name')).toBeFocused();
	await expect(page).toHaveURL('/tags');
	expect(sent).toBe(false);
	expect(seen).toEqual([]);
});

test('a link with unusable params is rewritten without them', async ({ page, server }) => {
	const seen = await signedIn(page, server, 2);
	const req = query(page, '/api/v1/tags');
	await page.goto('/tags?type=Nope&canonical=1&sort=created_at');
	await expect(page).toHaveURL('/tags?canonical=1');
	await expect(page.getByRole('status')).toHaveText("Left out filters this link had that can't be used: type, sort.");
	expect((await req).postDataJSON()).toEqual({ canonical: true });
	await expect(results(page).first()).toBeVisible();
	expect(seen).toEqual([]);
});

test('the results page, with the page in the QUERY URL', async ({ page, server }) => {
	const seen = await signedIn(page, server, 3);
	// Say there are 120 matching tags: three pages of 50.
	await page.route(
		(url) => url.pathname === '/api/v1/tags',
		async (route) => {
			const res = await route.fetch();
			await route.fulfill({ response: res, json: { ...((await res.json()) as object), total: 120 } });
		}
	);
	await page.goto('/tags?sort=uses');
	await expect(page.getByText('120 tags, page 1 of 3', { exact: true })).toBeVisible();
	const req = query(page, '/api/v1/tags');
	await page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: /Next/ }).click();
	await expect(page).toHaveURL('/tags?sort=uses&page=2');
	const sent = await req;
	expect(new URL(sent.url()).searchParams.get('page')).toBe('2');
	expect(sent.postDataJSON()).toEqual({ sort: 'uses' });
	expect(seen).toEqual([]);
});

test('searching too fast says how long to wait', async ({ page, server }) => {
	const seen = await signedIn(page, server, 4);
	await page.route(
		(url) => url.pathname === '/api/v1/creators',
		(route) =>
			route.fulfill({
				status: 429,
				headers: { 'Retry-After': '7' },
				contentType: 'application/problem+json',
				json: {
					type: 'https://github.com/rmb938/personal-aO3-mirror/blob/main/docs/api/problems.md#rate-limited',
					title: 'Too many requests',
					status: 429
				}
			})
	);
	await page.goto('/creators');
	await expect(page.getByRole('alert')).toHaveText('Searching too fast. Try again in 7 seconds.');
	expect(seen).toEqual([failedLoad(429)]);
});

test('the header opens Creators: search by name, sort by works, and open one', async ({ page, server }) => {
	const seen = await signedIn(page, server, 5);
	const browse = page.getByRole('navigation', { name: 'Browse' });
	await browse.getByRole('link', { name: 'Creators' }).click();
	await expect(page).toHaveURL('/creators');
	await expect(page).toHaveTitle('Creators · ao3mirror');
	await expect(browse.getByRole('link', { name: 'Creators' })).toHaveAttribute('aria-current', 'page');
	await expect(results(page)).toHaveText(['fixture_author · 3 works', 'fixture_pseud (fixture_coauthor) · 1 work']);

	const form = page.getByRole('form', { name: 'Search creators' });
	await form.getByRole('searchbox', { name: 'Name' }).fill('coauthor');
	let req = query(page, '/api/v1/creators');
	await form.getByRole('button', { name: 'Search creators' }).click();
	expect((await req).postDataJSON()).toEqual({ name: 'coauthor' });
	await expect(page).toHaveURL('/creators?name=coauthor');
	await expect(page.getByText('1 creator', { exact: true })).toBeVisible();
	await expect(results(page)).toHaveText(['fixture_pseud (fixture_coauthor) · 1 work']);

	await form.getByRole('searchbox', { name: 'Name' }).fill('');
	await form.getByLabel('Sort by').selectOption('Works');
	await form.getByLabel('Direction').selectOption('Ascending');
	req = query(page, '/api/v1/creators');
	await form.getByRole('button', { name: 'Search creators' }).click();
	expect((await req).postDataJSON()).toEqual({ sort: 'works', direction: 'asc' });
	await expect(page).toHaveURL('/creators?sort=works&direction=asc');
	await expect(results(page)).toHaveText([/^fixture_pseud/, /^fixture_author/]);

	await page.getByRole('link', { name: 'fixture_pseud' }).click();
	await expect(page.getByRole('heading', { name: 'fixture_pseud', level: 1 })).toBeVisible();
	await expect(browse.getByRole('link', { name: 'Creators' })).toHaveAttribute('aria-current', 'page');
	expect(seen).toEqual([]);
});

test('a creator search that matches nothing says so', async ({ page, server }) => {
	const seen = await signedIn(page, server, 6);
	await page.goto('/creators?name=lorem');
	await expect(page.getByText('Nothing in your mirror matches this search.')).toBeVisible();
	expect(seen).toEqual([]);
});
