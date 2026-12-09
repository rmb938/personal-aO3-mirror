import type { Page } from '@playwright/test';

import { expect, problems, type Server, test } from './fixtures';
import { signIn } from './signin';

// The browse pages (docs/part4-ui.md Part 4b stage 13): series, tag, creator and collection
// pages so far, over the seeded works, series and tags (internal/e2eseed). Each test signs the `browse` account in
// with its own recovery code.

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

/** A seeded tag's ID (internal/e2eseed seedTags). */
function tagId(server: Server, name: string): number {
	const id = server.tags[name];
	if (id === undefined) {
		throw new Error(`the seed has no tag ${name}`);
	}
	return id;
}

/** A tag page's related tags under one heading ("Metatags:"). */
function relation(page: Page, heading: string) {
	return page.getByRole('region', { name: heading });
}

test("a tag's page: what kind it is, its related tags and its works", async ({ page, server }) => {
	const seen = await signedIn(page, server, 4);
	await page.goto(`/tags/${String(tagId(server, 'Fixture Fandom'))}`);
	await expect(page).toHaveTitle('Fixture Fandom · ao3mirror');
	await expect(page.getByRole('heading', { name: 'Fixture Fandom', level: 1 })).toBeVisible();
	await expect(page.getByText("This tag belongs to the Fandom Category. It's a canonical tag.")).toBeVisible();
	await expect(page.getByRole('note')).toHaveCount(0);

	await expect(page.getByRole('heading', { level: 2 })).toHaveText([
		'Parent tags (more general):',
		'Tags with the same meaning:',
		'Metatags:',
		'Subtags:',
		'Child tags (more specific):',
		'Works',
		// The blurbs' titles.
		'Fixture Work Chaptered',
		'Fixture Work Anonymous',
		'Fixture Work One-Shot',
		'Fixture Work Hostile'
	]);
	// A group is labelled with its type only where that isn't the tag's own.
	await expect(relation(page, 'Parent tags (more general)').getByRole('list', { name: 'Media' })).toHaveText(
		'Fixture Media'
	);
	await expect(relation(page, 'Tags with the same meaning').getByRole('listitem')).toHaveText('Fixture Fandom Synonym');
	await expect(relation(page, 'Metatags').getByRole('listitem')).toHaveText('Fixture Meta Fandom');
	await expect(relation(page, 'Subtags').getByRole('link')).toHaveAttribute(
		'href',
		`/tags/${String(tagId(server, 'Fixture Sub Fandom'))}`
	);
	await expect(relation(page, 'Child tags (more specific)').getByRole('list', { name: 'Character' })).toHaveText(
		'Fixture Character A'
	);
	await expect(page.getByText('4 works')).toBeVisible();
	expect(seen).toEqual([]);
});

test("a synonym's page links what it was merged into; a sub tag's lists only its works", async ({ page, server }) => {
	const seen = await signedIn(page, server, 5);
	await page.goto(`/tags/${String(tagId(server, 'Fixture Fandom'))}`);
	await relation(page, 'Tags with the same meaning').getByRole('link', { name: 'Fixture Fandom Synonym' }).click();
	await expect(page).toHaveURL(`/tags/${String(tagId(server, 'Fixture Fandom Synonym'))}`);
	await expect(page.getByText('This tag belongs to the Fandom Category.', { exact: true })).toBeVisible();
	// The synonym's own AO3 page was never read: AO3's merge was seen from the other side.
	await expect(page.getByRole('note')).toHaveText(
		"This tag's AO3 page hasn't been mirrored yet, so its related tags aren't known."
	);
	const merger = page.getByRole('region', { name: 'Mergers' });
	await expect(merger.getByRole('paragraph')).toHaveText(
		"Fixture Fandom Synonym has been made a synonym of Fixture Fandom. Works tagged with Fixture Fandom Synonym show up in Fixture Fandom's filter."
	);
	await expect(page.getByText('No mirrored work has this tag.')).toBeVisible();

	await merger.getByRole('link', { name: 'Fixture Fandom' }).click();
	await relation(page, 'Subtags').getByRole('link', { name: 'Fixture Sub Fandom' }).click();
	await expect(relation(page, 'Metatags').getByRole('listitem')).toHaveText('Fixture Fandom');
	await expect(page.getByText('1 work', { exact: true })).toBeVisible();
	await expect(page.getByRole('article')).toHaveText(/^Fixture Work Hostile/);
	expect(seen).toEqual([]);
});

test("a work's tags and a blurb's open their tag pages; a long group says how many more", async ({ page, server }) => {
	const seen = await signedIn(page, server, 6);
	const fandom = tagId(server, 'Fixture Fandom');
	// The seed's fandom has one child: say AO3 lists 150 characters under it.
	await page.route(
		(url) => url.pathname === `/api/v1/tags/${String(fandom)}`,
		async (route) => {
			const res = await route.fetch();
			const body = (await res.json()) as { children: { total: number }[] };
			await route.fulfill({
				response: res,
				json: { ...body, children: body.children.map((g) => ({ ...g, total: 150 })) }
			});
		}
	);
	await page.goto('/');
	await page
		.getByRole('article', { name: 'Fixture Work Chaptered' })
		.getByRole('list', { name: 'Fandoms' })
		.getByRole('link', { name: 'Fixture Fandom' })
		.click();
	await expect(page).toHaveURL(`/tags/${String(fandom)}`);
	await expect(
		relation(page, 'Child tags (more specific)').getByRole('list', { name: 'Characters' }).getByRole('listitem')
	).toHaveText(['Fixture Character A', 'and 149 more']);

	const { chaptered } = seeded(server);
	await page.goto(`/works/${String(chaptered)}`);
	await page.getByRole('list', { name: 'Characters' }).getByRole('link', { name: 'Fixture Character A' }).click();
	await expect(page).toHaveURL(`/tags/${String(tagId(server, 'Fixture Character A'))}`);
	await expect(page.getByText("This tag belongs to the Character Category. It's a canonical tag.")).toBeVisible();
	await expect(relation(page, 'Parent tags (more general)').getByRole('list', { name: 'Fandom' })).toHaveText(
		'Fixture Fandom'
	);
	await expect(page.getByRole('article')).toHaveText(/^Fixture Work Chaptered/);
	expect(seen).toEqual([]);
});

test('a tag the mirror lacks says so', async ({ page, server }) => {
	const seen = await signedIn(page, server, 7);
	await page.goto('/tags/999999');
	await expect(page.getByRole('alert')).toHaveText("This tag isn't in your mirror.");
	await expect(page).toHaveTitle('Tag · ao3mirror');
	expect(seen).toEqual([failedLoad(404)]);
});

test("a byline's creators open their pages, each with the works in their byline", async ({ page, server }) => {
	const seen = await signedIn(page, server, 8);
	await page.goto('/');
	await page
		.getByRole('article', { name: 'Fixture Work Chaptered' })
		.getByRole('link', { name: 'fixture_author' })
		.click();
	await expect(page).toHaveURL(/\/creators\/\d+$/);
	await expect(page).toHaveTitle('fixture_author · ao3mirror');
	const header = page.locator('header').filter({ has: page.getByRole('heading', { level: 1 }) });
	await expect(header).toHaveText('fixture_author');
	await expect(page.getByText('3 works')).toBeVisible();
	await expect(page.getByRole('article').getByRole('heading')).toHaveText([
		'Fixture Work Chaptered',
		'Fixture Work One-Shot',
		'Fixture Work Hostile'
	]);

	// A co-created work's byline links each creator; a pseud names the login it belongs to.
	const hostile = page.getByRole('article', { name: 'Fixture Work Hostile' });
	await expect(hostile.locator('.byline')).toHaveText('by fixture_author, fixture_pseud (fixture_coauthor)');
	await hostile.getByRole('link', { name: 'fixture_pseud (fixture_coauthor)' }).click();
	await expect(page).toHaveTitle('fixture_pseud · ao3mirror');
	await expect(page.getByRole('heading', { name: 'fixture_pseud', level: 1 })).toBeVisible();
	await expect(page.getByText('A pseud of fixture_coauthor.')).toBeVisible();
	await expect(page.getByText('1 work', { exact: true })).toBeVisible();
	await expect(page.getByRole('article')).toHaveText(/^Fixture Work Hostile/);
	expect(seen).toEqual([]);
});

test("a work's collection opens its page; a creator or collection the mirror lacks says so", async ({
	page,
	server
}) => {
	const seen = await signedIn(page, server, 9);
	const hostile = server.works[3];
	if (hostile === undefined) {
		throw new Error('the seed has fewer works than these tests expect');
	}
	await page.goto(`/works/${String(hostile)}`);
	await page.locator('dl.meta').getByRole('link', { name: 'Fixture Collection' }).click();
	await expect(page).toHaveTitle('Fixture Collection · ao3mirror');
	await expect(page.getByRole('heading', { name: 'Fixture Collection', level: 1 })).toBeVisible();
	await expect(page.getByText('Collection name: fixture_collection')).toBeVisible();
	await expect(page.getByText('1 work', { exact: true })).toBeVisible();
	await expect(page.getByRole('article')).toHaveText(/^Fixture Work Hostile/);

	await page.goto('/creators/999999');
	await expect(page.getByRole('alert')).toHaveText("This creator isn't in your mirror.");
	await expect(page).toHaveTitle('Creator · ao3mirror');
	await page.goto('/collections/999999');
	await expect(page.getByRole('alert')).toHaveText("This collection isn't in your mirror.");
	await expect(page).toHaveTitle('Collection · ao3mirror');
	expect(seen).toEqual([failedLoad(404), failedLoad(404)]);
});
