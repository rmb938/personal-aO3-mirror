import type { Page } from '@playwright/test';

import { expect, problems, type Server, test } from './fixtures';
import { signIn } from './signin';

// The Currently reading page (docs/part4-ui.md stage 9c-b): this device's saved places, most
// recently saved first, 20 to a page, each a blurb filled in by one works-by-ID request per
// page; a place whose work isn't in the mirror keeps its row. Each test signs the `reading`
// account in with its own recovery code and writes the places straight to storage.

/** IDs the seed never uses, so the mirror has no such work. */
const gone = (n: number) => 900_000 + n;

/** Signs in and starts collecting what the page logs: from here on there must be nothing. */
async function signedIn(page: Page, server: Server, code: number): Promise<string[]> {
	await signIn(page, server.accounts.reading, { recoveryCode: code });
	return problems(page);
}

/** Stores a chapter-1 place for each work, saved at the time given. The app reads it on load. */
async function storePlaces(page: Page, saved: Record<number, number>): Promise<void> {
	const places = Object.fromEntries(
		Object.entries(saved).map(([id, savedAt]) => [id, { view: 'chapter', position: 1, fraction: 0.5, savedAt }])
	);
	await page.evaluate((v) => {
		localStorage.setItem('ao3mirror.places', v);
	}, JSON.stringify(places));
}

/** The works the page's rows are for, in order: a blurb's work, or a missing work's ID. */
function rowIds(page: Page): Promise<number[]> {
	return page
		.locator('.reading article')
		.evaluateAll((els) =>
			els.map((e) => Number((e.querySelector('h2')?.id ?? e.getAttribute('aria-label') ?? '').replace(/\D/g, '')))
		);
}

/** Records the work IDs of each works-by-ID request from here on. */
function idRequests(page: Page): number[][] {
	const asked: number[][] = [];
	page.on('request', (req) => {
		const url = new URL(req.url());
		if (url.pathname === '/api/v1/works' && url.searchParams.has('ids')) {
			asked.push((url.searchParams.get('ids') ?? '').split(',').map(Number));
		}
	});
	return asked;
}

const byNumber = (a: number, b: number) => a - b;

test('lists saved places newest first, keeping a missing work in its row', async ({ page, server }) => {
	const seen = await signedIn(page, server, 0);
	const [first, second] = server.works;
	if (first === undefined || second === undefined) {
		throw new Error('the seed has too few works');
	}
	await storePlaces(page, { [second]: 1000, [gone(1)]: 2000, [first]: 3000 });
	await page.reload();
	const asked = idRequests(page);

	await page.getByRole('link', { name: 'Currently reading' }).click();
	await expect(page).toHaveURL('/reading');
	await expect(page.getByRole('heading', { name: 'Currently reading' })).toBeVisible();
	await expect(page.getByText('3 saved places')).toBeVisible();
	await expect(page.getByText(`Work ${String(gone(1))} is no longer in your mirror.`)).toBeVisible();
	expect(await rowIds(page)).toEqual([first, gone(1), second]);
	// One request for the page, for exactly its works.
	expect(asked).toHaveLength(1);
	expect([...(asked[0] ?? [])].sort(byNumber)).toEqual([first, second, gone(1)].sort(byNumber));

	// A blurb carries its place, when it was saved and the way back.
	const blurb = page.locator('.reading article').first();
	await expect(blurb.getByText(/Chapter 1, about 50% through, saved /)).toBeVisible();
	await expect(blurb.getByRole('link', { name: 'Continue reading' })).toHaveAttribute(
		'href',
		`/works/${String(first)}/chapters/1?resume=1`
	);

	// Forgetting the missing work removes its row and its stored place, and asks for nothing.
	const missing = page.getByRole('article', { name: `Work ${String(gone(1))}` });
	await missing.getByRole('button', { name: 'Forget' }).click();
	await expect(missing).toHaveCount(0);
	expect(await rowIds(page)).toEqual([first, second]);
	const stored = await page.evaluate(() =>
		Object.keys(JSON.parse(localStorage.getItem('ao3mirror.places') ?? '{}') as object)
	);
	expect(stored.map(Number).sort(byNumber)).toEqual([first, second].sort(byNumber));
	expect(asked).toHaveLength(1);
	expect(seen).toEqual([]);
});

test('pages 20 at a time, asking only for a row moved up after a forget', async ({ page, server }) => {
	const seen = await signedIn(page, server, 1);
	// 25 places: the seeded works first (the most recent), then works the mirror lacks.
	const saved: Record<number, number> = {};
	server.works.forEach((id, i) => {
		saved[id] = 10_000 - i;
	});
	for (let n = 1; n <= 25 - server.works.length; n++) {
		saved[gone(n)] = 5_000 - n;
	}
	await storePlaces(page, saved);
	const asked = idRequests(page);
	await page.goto('/reading');

	await expect(page.getByText('25 saved places, page 1 of 2')).toBeVisible();
	await expect(page.locator('.reading article')).toHaveCount(20);
	expect((await rowIds(page)).slice(0, server.works.length)).toEqual(server.works);
	expect(asked).toHaveLength(1);
	expect(asked[0]).toHaveLength(20);

	// Forgetting a row moves the next page's first up, and only that one is asked for. The
	// paging comes from the places, so the page still has 20 rows.
	const nextFirst = gone(20 - server.works.length + 1);
	await page
		.getByRole('article', { name: `Work ${String(gone(1))}` })
		.getByRole('button', { name: 'Forget' })
		.click();
	await expect(page.getByText('24 saved places, page 1 of 2')).toBeVisible();
	await expect(page.getByRole('article', { name: `Work ${String(nextFirst)}` })).toBeVisible();
	await expect(page.locator('.reading article')).toHaveCount(20);
	expect(asked).toEqual([asked[0], [nextFirst]]);

	await page.getByRole('link', { name: 'Older →' }).click();
	await expect(page).toHaveURL('/reading?page=2');
	await expect(page.getByText('24 saved places, page 2 of 2')).toBeVisible();
	await expect(page.locator('.reading article')).toHaveCount(4);
	expect(asked).toHaveLength(3);
	expect(asked[2]).toHaveLength(4);
	await page.getByRole('link', { name: '← Newer' }).click();
	await expect(page).toHaveURL('/reading');
	// Page 1's blurbs are already in hand.
	await expect(page.locator('.reading article')).toHaveCount(20);
	expect(asked).toHaveLength(3);

	// A page past the end shows the last one.
	await page.goto('/reading?page=9');
	await expect(page.getByText('24 saved places, page 2 of 2')).toBeVisible();
	expect(seen).toEqual([]);
});

test('says how to save a place when there are none', async ({ page, server }) => {
	const seen = await signedIn(page, server, 2);
	await page.goto('/reading');
	await expect(page.getByText('No saved places on this device.')).toBeVisible();
	await expect(page.locator('.reading article')).toHaveCount(0);
	expect(seen).toEqual([]);
});
