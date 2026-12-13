import type { Page, Route } from '@playwright/test';

import { expect, problems, type Server, test } from './fixtures';
import { signIn } from './signin';

// The "Open an AO3 link" box (docs/part4-ui.md Part 4b stage 16d), on the home page and the add
// page. The links are resolved by the real server against the seed (internal/e2eseed): its works
// keep their AO3 IDs, chapters 100101… and the fixture tag, creator and collection names. Only
// the 429 is mocked. Each test signs the `open_links` account in with its own recovery code.

const ao3 = 'https://archiveofourown.org';

const isResolve = (url: URL) => url.pathname === '/api/v1/ao3-links';

/** Signs in and starts collecting what the page logs: from here on there must be nothing. */
async function signedIn(page: Page, server: Server, code: number): Promise<string[]> {
	await signIn(page, server.accounts.open_links, { recoveryCode: code });
	return problems(page);
}

function failedLoad(status: number): string {
	return expect.stringMatching(
		new RegExp(`^console error: Failed to load resource: .* ${String(status)}`)
	) as unknown as string;
}

/** Pastes `url` into the box and opens it. */
async function open(page: Page, url: string): Promise<void> {
	await page.getByLabel('Open an AO3 link').fill(url);
	await page.getByRole('button', { name: 'Open', exact: true }).click();
}

test('a mirrored work or chapter opens at its page', async ({ page, server }) => {
	const seen = await signedIn(page, server, 0);
	const [chaptered, oneShot, , hostile] = server.works.map(String);
	const bodies: unknown[] = [];
	page.on('request', (r) => {
		if (isResolve(new URL(r.url()))) {
			bodies.push(r.postDataJSON());
		}
	});

	await page.goto('/');
	await open(page, `  ${ao3}/works/${oneShot ?? ''}  `);
	await expect(page).toHaveURL(`/works/${oneShot ?? ''}`);
	expect(bodies).toEqual([{ url: `${ao3}/works/${oneShot ?? ''}` }]);

	// A chapter by the work's link, and by AO3's bare chapter link: each at its position.
	await page.goto('/');
	await open(page, `${ao3}/works/${chaptered ?? ''}/chapters/100102#workskin`);
	await expect(page).toHaveURL(`/works/${chaptered ?? ''}/chapters/2`);
	await page.goto('/');
	await open(page, `${ao3}/chapters/100401`);
	await expect(page).toHaveURL(`/works/${hostile ?? ''}/chapters/1`);

	// A chapter the work doesn't have opens the work, which goes on to its first chapter.
	await page.goto('/');
	await open(page, `${ao3}/works/${chaptered ?? ''}/chapters/999`);
	await expect(page).toHaveURL(`/works/${chaptered ?? ''}/chapters/1`);
	expect(seen).toEqual([]);
});

test('a mirrored tag, series, creator or collection opens at its page', async ({ page, server }) => {
	const seen = await signedIn(page, server, 1);
	const heading = page.getByRole('heading', { level: 1 });

	// A listing's filters don't matter here.
	await page.goto('/');
	await open(page, `${ao3}/tags/Fixture%20Fandom/works?work_search[complete]=T`);
	await expect(page).toHaveURL(`/tags/${String(server.tags['Fixture Fandom'])}`);
	await expect(heading).toHaveText('Fixture Fandom');

	await page.goto('/');
	await open(page, `${ao3}/series/${String(server.series[0])}`);
	await expect(page).toHaveURL(`/series/${String(server.series[0])}`);

	// A user's link opens the pseud named like the login; a pseud's link, that pseud.
	await page.goto('/');
	await open(page, `${ao3}/users/fixture_author/works`);
	await expect(page).toHaveURL(/\/creators\/\d+$/);
	await expect(heading).toHaveText('fixture_author');
	await page.goto('/');
	await open(page, `${ao3}/users/fixture_coauthor/pseuds/fixture_pseud`);
	await expect(page).toHaveURL(/\/creators\/\d+$/);
	await expect(heading).toHaveText('fixture_pseud');

	await page.goto('/');
	await open(page, `${ao3}/collections/fixture_collection/works`);
	await expect(page).toHaveURL(/\/collections\/\d+$/);
	await expect(heading).toHaveText('Fixture Collection');
	expect(seen).toEqual([]);
});

test('a link not in the mirror offers to mirror it', async ({ page, server }) => {
	const seen = await signedIn(page, server, 2);
	const offer = page.getByRole('status');
	const addLink = page.getByLabel('AO3 link', { exact: true });

	await page.goto('/');
	await open(page, `${ao3}/works/999999`);
	await expect(offer).toHaveText('Not in the mirror yet. Mirror it?');
	await page.getByRole('link', { name: 'Mirror it?' }).click();
	await expect(page).toHaveURL(/^[^?]*\/sources\/new\?url=/);
	await expect(addLink).toHaveValue(`${ao3}/works/999999`);

	// From the add page: the offer fills its form in, and goes.
	await open(page, `${ao3}/tags/Fixture Unmirrored Tag/works`);
	await expect(offer).toHaveText('Not in the mirror yet. Mirror it?');
	await page.getByRole('link', { name: 'Mirror it?' }).click();
	await expect(addLink).toHaveValue(`${ao3}/tags/Fixture Unmirrored Tag/works`);
	await expect(offer).toBeHidden();

	// Bookmarks have no page; a bare chapter link the mirror lacks can't be mirrored.
	await open(page, `${ao3}/users/fixture_author/bookmarks`);
	await expect(offer).toHaveText('Bookmarks have no page of their own in the mirror. Mirror them?');
	await open(page, `${ao3}/chapters/999`);
	await expect(offer).toHaveText(
		"That chapter isn't in your mirror, and a chapter link without its work can't be mirrored. Paste the link of its work instead."
	);
	await expect(page.getByRole('link', { name: /^Mirror/ })).toHaveCount(0);
	expect(seen).toEqual([]);
});

test('a link that is none is refused under the box', async ({ page, server }) => {
	const seen = await signedIn(page, server, 3);
	let sent = 0;
	page.on('request', (r) => {
		if (isResolve(new URL(r.url()))) {
			sent++;
		}
	});
	const box = page.getByLabel('Open an AO3 link');

	await page.goto('/');
	await open(page, '  ');
	await expect(page.getByRole('alert')).toHaveText('Paste an AO3 link.');
	await expect(box).toHaveAttribute('aria-invalid', 'true');
	expect(sent).toBe(0);

	await open(page, 'https://example.com/fixture');
	await expect(page.getByRole('alert')).toHaveText(
		'use an archiveofourown.org or ao3.org URL, or a path starting with /'
	);
	await expect(box).toHaveAttribute('aria-invalid', 'true');
	expect(sent).toBe(1);

	// The next link clears it.
	await open(page, `${ao3}/works/999999`);
	await expect(page.getByRole('status')).toBeVisible();
	await expect(page.getByRole('alert')).toBeHidden();
	await expect(box).toHaveAttribute('aria-invalid', 'false');
	expect(seen).toEqual([failedLoad(422)]);
});

test('opening too fast says when to try again', async ({ page, server }) => {
	const seen = await signedIn(page, server, 4);
	await page.route(isResolve, (route: Route) =>
		route.fulfill({
			status: 429,
			headers: { 'Retry-After': '30' },
			contentType: 'application/problem+json',
			json: {
				type: 'https://github.com/rmb938/personal-aO3-mirror/blob/main/docs/api/problems.md#rate-limited',
				title: 'Too Many Requests',
				status: 429
			}
		})
	);
	await page.goto('/');
	await open(page, `${ao3}/works/1`);
	await expect(page.getByRole('alert')).toHaveText('Searching too fast. Try again in 30 seconds.');
	expect(seen).toEqual([failedLoad(429)]);
});
