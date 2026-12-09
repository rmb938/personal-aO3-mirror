import type { Page } from '@playwright/test';

import { expect, problems, type Server, test } from './fixtures';
import { signIn } from './signin';

// The browse pages (docs/part4-ui.md Part 4b stage 13): a series' page so far, over the seeded
// works and series (internal/e2eseed). Each test signs the `browse` account in with its own
// recovery code.

/** Signs in and starts collecting what the page logs: from here on there must be nothing. */
async function signedIn(page: Page, server: Server, code: number): Promise<string[]> {
	await signIn(page, server.accounts.browse, { recoveryCode: code });
	return problems(page);
}

/** The seeded series and the works in it (internal/e2eseed). */
function seeded(server: Server) {
	const [chaptered, oneShot] = server.works;
	const [series] = server.series;
	if (chaptered === undefined || oneShot === undefined || series === undefined) {
		throw new Error('the seed has fewer works or series than these tests expect');
	}
	return { chaptered, oneShot, series };
}

/** The metadata box's value for a label ("Stats:"). */
function meta(page: Page, label: string) {
	return page.locator('dl.meta > dt', { hasText: label }).locator('xpath=following-sibling::dd[1]');
}

/** A failed request, as the browser logs it. */
function failedLoad(status: number): string {
	return expect.stringMatching(
		new RegExp(`^console error: Failed to load resource: .* ${String(status)}`)
	) as unknown as string;
}

test("a series' page: its header, stats and parts in order, with the missing ones", async ({ page, server }) => {
	const seen = await signedIn(page, server, 0);
	const { chaptered, oneShot, series } = seeded(server);
	await page.goto(`/series/${String(series)}`);
	await expect(page).toHaveTitle('Fixture Series Partial · ao3mirror');
	const header = page.locator('header').filter({ has: page.getByRole('heading', { level: 1 }) });
	await expect(header.getByRole('heading', { name: 'Fixture Series Partial' })).toBeVisible();
	await expect(header.getByText('by fixture_author', { exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Download series EPUB' })).toBeVisible();

	await expect(page.locator('dl.meta > dt')).toHaveText([
		'Series Begun:',
		'Series Updated:',
		'Description:',
		'Notes:',
		'Stats:'
	]);
	await expect(meta(page, 'Series Begun:')).toHaveText('2025-01-02');
	await expect(meta(page, 'Series Updated:')).toHaveText('2025-06-07');
	await expect(meta(page, 'Description:')).toContainText('Fixture series summary.');
	await expect(meta(page, 'Notes:')).toContainText('Fixture series notes.');
	const stats = meta(page, 'Stats:');
	await expect(stats.getByRole('term')).toHaveText(['Words:', 'Works:', 'Complete:', 'Bookmarks:', 'Mirrored:']);
	await expect(stats.getByRole('definition')).toHaveText(['9,000', '4', 'No', '3', '2 of 4 works']);

	// Parts 1 and 3 are mirrored; 2 (known, never fetched) and 4 (unknown) are not.
	await expect(page.getByRole('note')).toHaveText(
		'This series is only partly mirrored: Parts 2 and 4 are not mirrored.'
	);
	const parts = page.getByRole('region', { name: 'Parts' });
	await expect(parts.locator('.part')).toHaveText([
		/^Part 1\s+Fixture Work Chaptered/,
		'Part 2: not in your mirror.',
		/^Part 3\s+Fixture Work One-Shot/,
		'Part 4: not in your mirror.'
	]);
	await expect(parts.getByRole('link', { name: 'Fixture Work Chaptered' })).toHaveAttribute(
		'href',
		`/works/${String(chaptered)}`
	);
	await expect(parts.getByRole('link', { name: 'Fixture Work One-Shot' })).toHaveAttribute(
		'href',
		`/works/${String(oneShot)}`
	);
	// Four parts fit on one page.
	await expect(page.getByRole('navigation', { name: 'Pages' })).toHaveCount(0);
	expect(seen).toEqual([]);
});

test("a long series' parts show 20 to a page", async ({ page, server }) => {
	const seen = await signedIn(page, server, 3);
	const { series } = seeded(server);
	// The seed's series has 4 parts: say AO3 lists 30, so parts 4 to 30 are missing.
	await page.route(
		(url) => url.pathname === `/api/v1/series/${String(series)}`,
		async (route) => {
			const res = await route.fetch();
			const body = (await res.json()) as Record<string, unknown>;
			const missing = [2, ...Array.from({ length: 27 }, (_, i) => i + 4)];
			await route.fulfill({ response: res, json: { ...body, works_total: 30, missing_positions: missing } });
		}
	);
	await page.goto(`/series/${String(series)}`);
	const parts = page.getByRole('region', { name: 'Parts' }).locator('.part');
	await expect(parts).toHaveCount(20);
	await expect(parts.last()).toHaveText('Part 20: not in your mirror.');

	await page.getByRole('link', { name: 'Older →' }).click();
	await expect(page).toHaveURL(`/series/${String(series)}?page=2`);
	await expect(parts).toHaveCount(10);
	await expect(parts.first()).toHaveText('Part 21: not in your mirror.');
	await expect(page.getByRole('link', { name: '← Newer' })).toBeVisible();
	expect(seen).toEqual([]);
});

test("a work's series line and partial-series banner open the series' page", async ({ page, server }) => {
	const seen = await signedIn(page, server, 1);
	const { oneShot, series } = seeded(server);
	await page.goto(`/works/${String(oneShot)}`);
	await page.getByRole('note').getByRole('link', { name: 'Fixture Series Partial' }).click();
	await expect(page).toHaveURL(`/series/${String(series)}`);
	await expect(page.getByRole('heading', { name: 'Fixture Series Partial', level: 1 })).toBeVisible();

	await page.goBack();
	await page.locator('dl.meta').getByRole('link', { name: 'Fixture Series Partial' }).click();
	await expect(page).toHaveURL(`/series/${String(series)}`);
	expect(seen).toEqual([]);
});

test('a series the mirror lacks says so', async ({ page, server }) => {
	const seen = await signedIn(page, server, 2);
	await page.goto('/series/999999');
	await expect(page.getByRole('alert')).toHaveText("This series isn't in your mirror.");
	await expect(page).toHaveTitle('Series · ao3mirror');
	expect(seen).toEqual([failedLoad(404)]);
});
