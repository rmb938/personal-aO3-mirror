import type { Page } from '@playwright/test';

import { expect, problems, type Server, test } from './fixtures';
import { signIn } from './signin';

// The Fandoms pages (docs/part4-ui.md Part 4b stage 13e) and the header's browse links, over the
// seeded medium: Fixture Media, over Fixture Fandom (on all 4 works) and Fixture Sub Fandom (on
// 1). Each test signs the `fandoms` account in with its own recovery code.

/** Signs in and starts collecting what the page logs: from here on there must be nothing. */
async function signedIn(page: Page, server: Server, code: number): Promise<string[]> {
	await signIn(page, server.accounts.fandoms, { recoveryCode: code });
	return problems(page);
}

function mediumId(server: Server): number {
	const id = server.tags['Fixture Media'];
	if (id === undefined) {
		throw new Error('the seed has no Fixture Media tag');
	}
	return id;
}

test('the header opens Fandoms: each medium with its most used fandoms', async ({ page, server }) => {
	const seen = await signedIn(page, server, 0);
	const browse = page.getByRole('navigation', { name: 'Browse' });
	await expect(browse.getByRole('link')).toHaveText(['Works', 'Fandoms', 'Tags', 'Creators', 'Sources', 'Status']);
	await expect(browse.getByRole('link', { name: 'Works' })).toHaveAttribute('aria-current', 'page');

	await browse.getByRole('link', { name: 'Fandoms' }).click();
	await expect(page).toHaveURL('/media');
	await expect(page).toHaveTitle('Fandoms · ao3mirror');
	await expect(browse.getByRole('link', { name: 'Fandoms' })).toHaveAttribute('aria-current', 'page');
	await expect(browse.getByRole('link', { name: 'Works' })).not.toHaveAttribute('aria-current');
	await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Fixture Media']);
	await expect(page.getByRole('list', { name: 'Most used Fixture Media fandoms' }).getByRole('listitem')).toHaveText([
		'Fixture Fandom (4)',
		'Fixture Sub Fandom (1)'
	]);
	// Both are shown, so there is no "All N fandoms" link.
	await expect(page.getByRole('link', { name: /^All \d+ fandoms$/ })).toHaveCount(0);

	await page.getByRole('link', { name: 'Fixture Sub Fandom' }).click();
	await expect(page).toHaveURL(`/tags/${String(server.tags['Fixture Sub Fandom'])}`);
	await expect(page.getByRole('heading', { name: 'Fixture Sub Fandom', level: 1 })).toBeVisible();
	expect(seen).toEqual([]);
});

test('a medium with more fandoms than it shows links to all of them', async ({ page, server }) => {
	const seen = await signedIn(page, server, 1);
	// Say the medium has 40 fandoms.
	await page.route(
		(url) => url.pathname === '/api/v1/media',
		async (route) => {
			const res = await route.fetch();
			const body = (await res.json()) as { items: object[] };
			await route.fulfill({
				response: res,
				json: { ...body, items: body.items.map((m) => ({ ...m, fandoms_total: 40 })) }
			});
		}
	);
	await page.goto('/media');
	await page.getByRole('link', { name: 'All 40 fandoms' }).click();
	await expect(page).toHaveURL(`/media/${String(mediumId(server))}`);
	await expect(page.getByRole('heading', { name: 'Fixture Media Fandoms', level: 1 })).toBeVisible();
	expect(seen).toEqual([]);
});

test("a medium's fandoms, by name or by uses, a page at a time", async ({ page, server }) => {
	const seen = await signedIn(page, server, 2);
	const id = mediumId(server);
	// Say the medium has 250 fandoms: three pages of 100.
	await page.route(
		(url) => url.pathname === `/api/v1/media/${String(id)}/fandoms`,
		async (route) => {
			const res = await route.fetch();
			await route.fulfill({ response: res, json: { ...((await res.json()) as object), total: 250 } });
		}
	);
	await page.goto('/media');
	await page.getByRole('link', { name: 'Fixture Media', exact: true }).click();
	await expect(page).toHaveURL(`/media/${String(id)}`);
	await expect(page).toHaveTitle('Fixture Media Fandoms · ao3mirror');
	await expect(page.getByRole('list', { name: 'Fandoms' }).getByRole('listitem')).toHaveText([
		'Fixture Fandom (4)',
		'Fixture Sub Fandom (1)'
	]);
	await expect(page.getByText('250 fandoms, page 1 of 3')).toBeVisible();

	const sort = page.getByRole('navigation', { name: 'Sort fandoms' });
	await expect(sort.getByText('Name')).toHaveAttribute('aria-current', 'true');
	const byUses = page.waitForRequest((req) => new URL(req.url()).searchParams.get('sort') === 'uses');
	await sort.getByRole('link', { name: 'Uses' }).click();
	await byUses;
	await expect(page).toHaveURL(`/media/${String(id)}?sort=uses`);
	await expect(sort.getByRole('link', { name: 'Name' })).toBeVisible();

	// The pager keeps the sort; another sort goes back to page 1.
	await page.getByRole('link', { name: 'Next →' }).click();
	await expect(page).toHaveURL(`/media/${String(id)}?sort=uses&page=2`);
	await expect(page.getByText('250 fandoms, page 2 of 3')).toBeVisible();
	await expect(page.getByRole('link', { name: '← Previous' })).toBeVisible();
	await sort.getByRole('link', { name: 'Name' }).click();
	await expect(page).toHaveURL(`/media/${String(id)}`);
	expect(seen).toEqual([]);
});

test("a medium the mirror lacks, or a tag that isn't one, says so", async ({ page, server }) => {
	const seen = await signedIn(page, server, 3);
	await page.goto('/media/999999');
	await expect(page.getByRole('alert')).toHaveText("This medium isn't in your mirror.");
	await expect(page).toHaveTitle('Fandoms · ao3mirror');
	// A fandom is a tag, but not a medium: only the fandoms route answers 404.
	await page.goto(`/media/${String(server.tags['Fixture Fandom'])}`);
	await expect(page.getByRole('alert')).toHaveText("This medium isn't in your mirror.");
	// The tag and the fandoms for the unknown ID, then the fandoms for the fandom.
	expect(seen).toEqual([failedLoad(404), failedLoad(404), failedLoad(404)]);
});

/** A failed request, as the browser logs it. */
function failedLoad(status: number): string {
	return expect.stringMatching(
		new RegExp(`^console error: Failed to load resource: .* ${String(status)}`)
	) as unknown as string;
}
