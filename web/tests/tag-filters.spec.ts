import type { Page, Request } from '@playwright/test';

import { expect, problems, type Server, test } from './fixtures';
import { signIn } from './signin';

// The filter panel's tags to include and exclude (docs/part4-ui.md Part 4b stage 14b-2): the
// picker over QUERY /tags, the chips with names loaded for a URL's IDs, and a tag page's link to
// every work with that tag. The seed's free-form tags: Freeform One is on Chaptered and
// One-Shot, Freeform Two on Chaptered and Hostile. Each test signs the `tag_filters` account in
// with its own recovery code.

async function signedIn(page: Page, server: Server, code: number): Promise<string[]> {
	await signIn(page, server.accounts.tag_filters, { recoveryCode: code });
	return problems(page);
}

function filters(page: Page) {
	return page.getByRole('form', { name: 'Sort and filter' });
}

function titles(page: Page) {
	return page.getByRole('article').getByRole('heading', { level: 2 });
}

function tagId(server: Server, name: string): number {
	const id = server.tags[name];
	if (id === undefined) {
		throw new Error(`the seed has no ${name} tag`);
	}
	return id;
}

/** Waits for the next request to `path` with `method`. */
function request(page: Page, method: string, path: string): Promise<Request> {
	return page.waitForRequest((req) => req.method() === method && new URL(req.url()).pathname === path);
}

test('tags picked by name include and exclude works', async ({ page, server }) => {
	const seen = await signedIn(page, server, 0);
	const one = tagId(server, 'Fixture Freeform One');
	const two = tagId(server, 'Fixture Freeform Two');
	const panel = filters(page);
	const include = panel.getByRole('combobox', { name: 'Tags to include' });

	// A name search, then a click on the answer.
	const search = request(page, 'QUERY', '/api/v1/tags');
	await include.fill('freeform on');
	expect((await search).postDataJSON()).toEqual({ name: 'freeform on', sort: 'uses' });
	const options = panel.getByRole('listbox', { name: 'Tags to include: matching tags' }).getByRole('option');
	await expect(options).toHaveText([/^Fixture Freeform One/]);
	await options.first().click();
	await expect(include).toHaveValue('');
	await expect(panel.getByRole('list', { name: 'Tags to include' })).toHaveText(/Fixture Freeform One/);

	const works = request(page, 'QUERY', '/api/v1/works');
	await panel.getByRole('button', { name: 'Sort and filter' }).click();
	expect((await works).postDataJSON()).toEqual({ tag_ids: [one] });
	await expect(page).toHaveURL(`/?tag=${String(one)}`);
	await expect(titles(page)).toHaveText([/Fixture Work Chaptered/, /Fixture Work One-Shot/]);

	// The keyboard: the arrow picks the highlighted tag and Enter adds it, not submitting.
	const exclude = panel.getByRole('combobox', { name: 'Tags to exclude' });
	await exclude.fill('freeform');
	const excludeOptions = panel.getByRole('listbox', { name: 'Tags to exclude: matching tags' }).getByRole('option');
	// Freeform One is chosen already, so only Two is offered.
	await expect(excludeOptions).toHaveText([/^Fixture Freeform Two/]);
	await exclude.press('ArrowDown');
	await expect(excludeOptions.first()).toHaveAttribute('aria-selected', 'true');
	await exclude.press('Enter');
	await expect(page).toHaveURL(`/?tag=${String(one)}`);
	await expect(panel.getByRole('list', { name: 'Tags to exclude' })).toHaveText(/Fixture Freeform Two/);

	await panel.getByRole('button', { name: 'Sort and filter' }).click();
	await expect(page).toHaveURL(`/?tag=${String(one)}&exclude_tag=${String(two)}`);
	await expect(titles(page)).toHaveText([/Fixture Work One-Shot/]);

	// Back shows the URL's tags again.
	await page.goBack();
	await expect(panel.getByRole('list', { name: 'Tags to exclude' })).toHaveCount(0);
	await expect(titles(page)).toHaveCount(2);
	expect(seen).toEqual([]);
});

test("a link's tags show by name, and a chip removes its tag", async ({ page, server }) => {
	const seen = await signedIn(page, server, 1);
	const one = tagId(server, 'Fixture Freeform One');
	const two = tagId(server, 'Fixture Freeform Two');
	const missing = 999_999_999;
	const lookup = request(page, 'QUERY', '/api/v1/tags');
	await page.goto(`/?tag=${String(one)}&tag=${String(missing)}&exclude_tag=${String(two)}`);
	expect((await lookup).postDataJSON()).toEqual({ ids: [one, missing, two] });

	const panel = filters(page);
	const included = panel.getByRole('list', { name: 'Tags to include' });
	await expect(included.getByRole('listitem')).toHaveText([
		/Fixture Freeform One/,
		new RegExp(`Tag ${String(missing)} \\(not in your mirror\\)`)
	]);
	await expect(panel.getByRole('list', { name: 'Tags to exclude' })).toHaveText(/Fixture Freeform Two/);
	// A tag the mirror lacks matches no work.
	await expect(page.getByText('No mirrored work matches these filters.')).toBeVisible();

	await included.getByRole('button', { name: `Remove Tag ${String(missing)} (not in your mirror)` }).click();
	await panel.getByRole('button', { name: 'Remove Fixture Freeform Two' }).click();
	await panel.getByRole('button', { name: 'Sort and filter' }).click();
	await expect(page).toHaveURL(`/?tag=${String(one)}`);
	await expect(titles(page)).toHaveCount(2);
	expect(seen).toEqual([]);
});

test('the picker waits for two characters and says when nothing matches or it searches too fast', async ({
	page,
	server
}) => {
	const seen = await signedIn(page, server, 2);
	const panel = filters(page);
	const include = panel.getByRole('combobox', { name: 'Tags to include' });
	let searches = 0;
	page.on('request', (req) => {
		if (req.method() === 'QUERY' && new URL(req.url()).pathname === '/api/v1/tags') {
			searches++;
		}
	});

	await include.fill('f');
	await expect(include).toHaveAttribute('aria-expanded', 'false');
	await include.fill('lorem ipsum');
	await expect(panel.getByRole('status')).toHaveText('No mirrored tag matches.');
	expect(searches).toBe(1);

	// Escape shuts the list.
	await include.press('Escape');
	await expect(include).toHaveAttribute('aria-expanded', 'false');

	await page.route(
		(url) => url.pathname === '/api/v1/tags',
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
	await include.fill('fixture');
	await expect(panel.getByRole('status')).toHaveText('Searching too fast. Try again in 7 seconds.');
	expect(seen).toEqual([failedLoad(429)]);
});

test("a tag page's link filters every work with the tag", async ({ page, server }) => {
	const seen = await signedIn(page, server, 3);
	const two = tagId(server, 'Fixture Freeform Two');
	await page.goto(`/tags/${String(two)}`);
	await page.getByRole('link', { name: 'Filter works with this tag' }).click();
	await expect(page).toHaveURL(`/?tag=${String(two)}`);
	await expect(filters(page).getByRole('list', { name: 'Tags to include' })).toHaveText(/Fixture Freeform Two/);
	await expect(titles(page)).toHaveText([/Fixture Work Chaptered/, /Fixture Work Hostile/]);
	expect(seen).toEqual([]);
});

function failedLoad(status: number): string {
	return expect.stringMatching(
		new RegExp(`^console error: Failed to load resource: .* ${String(status)}`)
	) as unknown as string;
}
