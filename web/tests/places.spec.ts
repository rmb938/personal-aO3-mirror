import type { Locator, Page } from '@playwright/test';

import { expect, problems, type Server, test } from './fixtures';
import { signIn } from './signin';

// Saved reading places (docs/part4-ui.md stage 9b): "Save my place" saves where the top of the
// screen is, only when pressed; the work's opening views and the home page offer the way back;
// each can be forgotten. Each test signs the `places` account in with its own recovery code.

// Short, so the seeded chapters scroll.
test.use({ viewport: { width: 900, height: 500 } });

/** Signs in and starts collecting what the page logs: from here on there must be nothing. */
async function signedIn(page: Page, server: Server, code: number): Promise<string[]> {
	await signIn(page, server.accounts.places, { recoveryCode: code });
	return problems(page);
}

function works(server: Server): { chaptered: number; oneShot: number } {
	const [chaptered, oneShot] = server.works;
	if (chaptered === undefined || oneShot === undefined) {
		throw new Error('the seed has too few works');
	}
	return { chaptered, oneShot };
}

/** Scrolls so that `fraction` of `el` is at the top of the screen, and returns the scroll. */
async function scrollInto(el: Locator, fraction: number): Promise<number> {
	return el.evaluate((e, f) => {
		const box = e.getBoundingClientRect();
		window.scrollBy(0, box.top + f * box.height);
		return window.scrollY;
	}, fraction);
}

/** How far through `el` the top of the screen is (0 to 1), as "Save my place" measures it. */
function fractionAtTop(el: Locator): Promise<number> {
	return el.evaluate((e) => {
		const box = e.getBoundingClientRect();
		return -box.top / box.height;
	});
}

function scrollY(page: Page): Promise<number> {
	return page.evaluate(() => window.scrollY);
}

/** The stored places, as JSON. */
async function storedPlaces(page: Page): Promise<unknown> {
	return JSON.parse((await page.evaluate(() => localStorage.getItem('ao3mirror.places'))) ?? 'null');
}

function blurb(page: Page, id: number): Locator {
	return page.locator('article.blurb').filter({ has: page.locator(`#blurb-${String(id)}`) });
}

const offer = (page: Page) => page.getByRole('region', { name: 'Your saved place' });

test('a saved place is offered on the work and the home page, and continues there', async ({ page, server }) => {
	const seen = await signedIn(page, server, 0);
	const { chaptered } = works(server);
	await page.goto(`/works/${String(chaptered)}/chapters/2`);
	await expect(page.locator('#chapter-2 div.userstuff')).toBeVisible();
	// Only the opening views offer a place; none is saved yet anyway.
	await expect(offer(page)).toHaveCount(0);

	expect(await scrollInto(page.locator('#chapter-2'), 0.4)).toBeGreaterThan(0);
	await page.getByRole('button', { name: 'Save my place' }).click();
	await expect(page.getByRole('status')).toHaveText('Place saved');

	// Stored as numbers only: the work ID, the view, the position, the fraction, the time.
	const stored = (await storedPlaces(page)) as Record<string, { savedAt: number }>;
	expect(Object.keys(stored)).toEqual([String(chaptered)]);
	const saved = stored[String(chaptered)];
	expect(saved).toEqual({
		view: 'chapter',
		position: 2,
		fraction: expect.closeTo(0.4, 2),
		anchor: { path: [expect.any(Number)], fraction: expect.any(Number) },
		savedAt: saved?.savedAt
	});
	expect(typeof saved?.savedAt).toBe('number');

	// The home page: Continue on the work's blurb.
	await page.goto('/');
	const card = blurb(page, chaptered);
	await expect(card.getByText('(Chapter 2, about 40% through)')).toBeVisible();
	await card.getByRole('link', { name: 'Continue reading' }).click();
	await expect(page).toHaveURL(`/works/${String(chaptered)}/chapters/2`);
	await expect.poll(() => fractionAtTop(page.locator('#chapter-2'))).toBeCloseTo(0.4, 2);

	// Its first chapter offers the place too; a later chapter doesn't.
	await page.goto(`/works/${String(chaptered)}`);
	await expect(page).toHaveURL(`/works/${String(chaptered)}/chapters/1`);
	await expect(offer(page)).toContainText('Your saved place: Chapter 2, about 40% through.');
	await offer(page).getByRole('link', { name: 'Continue reading' }).click();
	await expect(page).toHaveURL(`/works/${String(chaptered)}/chapters/2`);
	await expect.poll(() => fractionAtTop(page.locator('#chapter-2'))).toBeCloseTo(0.4, 2);
	await expect(offer(page)).toHaveCount(0);

	// The param is gone, so a reload stays where the reader has got to, not the saved place.
	await page.evaluate(() => {
		window.scrollTo(0, 0);
	});
	await page.reload();
	await expect(page.locator('#chapter-2 div.userstuff')).toBeVisible();
	expect(await scrollY(page)).toBe(0);
	expect(seen).toEqual([]);
});

/** The chapter text's paragraph at the top of the screen, and how far into it the top is. */
function paragraphAtTop(text: Locator): Promise<{ index: number; fraction: number }> {
	return text.evaluate((e) => {
		const children = [...e.children];
		const index = children.findIndex((c) => c.getBoundingClientRect().bottom > 0);
		const box = children[index]?.getBoundingClientRect();
		return { index, fraction: box === undefined ? 0 : -box.top / box.height };
	});
}

test('a place stays on its paragraph when the width and text size change', async ({ page, server }) => {
	const seen = await signedIn(page, server, 6);
	const { chaptered } = works(server);
	// Chapter 1 mixes text with what doesn't reflow with it (images, a rule, a list), so a
	// fraction of the whole chapter would land elsewhere after the change; the anchor doesn't.
	// Shorter still, so the page scrolls far enough to put a late paragraph at the top.
	await page.setViewportSize({ width: 900, height: 300 });
	await page.goto(`/works/${String(chaptered)}/chapters/1`);
	const text = page.locator('#chapter-1 div.userstuff');
	await expect(text).toBeVisible();
	const square = page.getByRole('img', { name: 'fixture square' });
	await expect.poll(() => square.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
	// The text's tenth block: the second plain paragraph after the images, rule and list.
	expect(await scrollInto(text.locator(':scope > *').nth(9), 0.5)).toBeGreaterThan(0);
	expect(await paragraphAtTop(text)).toEqual({ index: 9, fraction: expect.closeTo(0.5, 2) });
	await page.getByRole('button', { name: 'Save my place' }).click();
	expect(await storedPlaces(page)).toMatchObject({ [String(chaptered)]: { position: 1, anchor: { path: [9] } } });

	// Narrower and larger: every paragraph is a different height now.
	await page.getByRole('button', { name: 'Settings' }).click();
	const panel = page.locator('#reader-settings');
	await panel.getByRole('combobox', { name: 'Reading width' }).selectOption('Narrow');
	await panel.getByRole('button', { name: 'Larger text' }).click();
	await panel.getByRole('button', { name: 'Larger text' }).click();
	await panel.getByRole('button', { name: 'Close' }).click();

	await page.goto('/');
	await blurb(page, chaptered).getByRole('link', { name: 'Continue reading' }).click();
	await expect(page).toHaveURL(`/works/${String(chaptered)}/chapters/1`);
	// The same paragraph, about halfway in (the anchor counts the margin below it, whose share of
	// the paragraph's height changes with the width).
	await expect.poll(() => paragraphAtTop(text)).toEqual({ index: 9, fraction: expect.closeTo(0.5, 1) });
	expect(seen).toEqual([]);
});

test('scrolling without saving saves nothing', async ({ page, server }) => {
	const seen = await signedIn(page, server, 1);
	const { chaptered } = works(server);
	await page.goto(`/works/${String(chaptered)}/chapters/1`);
	await expect(page.locator('#chapter-1 div.userstuff')).toBeVisible();
	await page.mouse.wheel(0, 5000);
	await page.getByRole('link', { name: 'Next Chapter →' }).last().click();
	await expect(page.locator('#chapter-2 div.userstuff')).toBeVisible();
	await page.mouse.wheel(0, 5000);
	expect(await storedPlaces(page)).toBeNull();
	await page.goto(`/works/${String(chaptered)}/chapters/1`);
	await expect(page.locator('#chapter-1 div.userstuff')).toBeVisible();
	await expect(offer(page)).toHaveCount(0);
	expect(seen).toEqual([]);
});

test('a place saved in the entire work continues in the entire work', async ({ page, server }) => {
	const seen = await signedIn(page, server, 2);
	const { chaptered } = works(server);
	await page.goto(`/works/${String(chaptered)}?view_full_work=true`);
	await expect(page.locator('#chapter-3 div.userstuff')).toBeVisible();
	expect(await scrollInto(page.locator('#chapter-2'), 0.5)).toBeGreaterThan(0);
	await page.getByRole('button', { name: 'Save my place' }).click();
	expect(await storedPlaces(page)).toMatchObject({
		[String(chaptered)]: { view: 'full', position: 2, fraction: expect.closeTo(0.5, 2) }
	});

	// Chapter 1 is an opening view; Continue goes back to the entire work, at the place.
	await page.goto(`/works/${String(chaptered)}/chapters/1`);
	await offer(page).getByRole('link', { name: 'Continue reading' }).click();
	await expect(page).toHaveURL(`/works/${String(chaptered)}?view_full_work=true`);
	await expect.poll(() => fractionAtTop(page.locator('#chapter-2'))).toBeCloseTo(0.5, 2);
	expect(seen).toEqual([]);
});

test('a one-shot saves and continues without chapters', async ({ page, server }) => {
	const seen = await signedIn(page, server, 3);
	const { oneShot } = works(server);
	await page.goto(`/works/${String(oneShot)}`);
	const text = page.locator('#chapters');
	await expect(text.locator('div.userstuff')).toBeVisible();
	// The one-shot is short, so the page may not scroll as far as asked (it depends on the
	// fonts): the place is wherever the top of the screen ended up.
	expect(await scrollInto(text, 0.2)).toBeGreaterThan(0);
	const at = await fractionAtTop(text);
	expect(at).toBeGreaterThan(0.05);
	await page.getByRole('button', { name: 'Save my place' }).click();
	expect(await storedPlaces(page)).toMatchObject({
		[String(oneShot)]: { view: 'full', position: 1, fraction: expect.closeTo(at, 2) }
	});
	// The one-shot's page is its opening view: the offer appears there at once.
	await expect(offer(page)).toContainText(`Your saved place: about ${String(Math.round(at * 100))}% through.`);

	// Continue on the page already shown changes only the query, and still scrolls.
	await page.evaluate(() => {
		window.scrollTo(0, 0);
	});
	await offer(page).getByRole('link', { name: 'Continue reading' }).click();
	await expect(page).toHaveURL(`/works/${String(oneShot)}?view_full_work=true`);
	await expect.poll(() => fractionAtTop(text)).toBeCloseTo(at, 2);

	// Back up to the top and Continue again: it scrolls again.
	await page.evaluate(() => {
		window.scrollTo(0, 0);
	});
	await offer(page).getByRole('link', { name: 'Continue reading' }).click();
	await expect.poll(() => fractionAtTop(text)).toBeCloseTo(at, 2);
	expect(seen).toEqual([]);
});

test('a place can be forgotten from the work, the home page, or all at once', async ({ page, server }) => {
	const seen = await signedIn(page, server, 4);
	const { chaptered, oneShot } = works(server);
	const save = async (path: string) => {
		await page.goto(path);
		await expect(page.locator('#chapters div.userstuff').first()).toBeVisible();
		await page.getByRole('button', { name: 'Save my place' }).click();
	};

	// From the work's banner.
	await save(`/works/${String(chaptered)}/chapters/1`);
	await expect(offer(page)).toBeVisible();
	await offer(page).getByRole('button', { name: 'Forget my place' }).click();
	await expect(offer(page)).toHaveCount(0);
	expect(await storedPlaces(page)).toEqual({});

	// From the home page's blurb.
	await save(`/works/${String(chaptered)}/chapters/1`);
	await page.goto('/');
	await blurb(page, chaptered).getByRole('button', { name: 'Forget' }).click();
	await expect(blurb(page, chaptered).getByRole('link', { name: 'Continue reading' })).toHaveCount(0);
	expect(await storedPlaces(page)).toEqual({});

	// All at once, from Settings, after asking.
	await save(`/works/${String(chaptered)}/chapters/1`);
	await save(`/works/${String(oneShot)}`);
	await page.goto('/');
	await page.getByRole('button', { name: 'Settings' }).click();
	const panel = page.locator('#reader-settings');
	await expect(panel.getByText('2 works have a saved place.')).toBeVisible();
	await panel.getByRole('button', { name: 'Forget all saved places' }).click();
	await expect(panel.getByText('Forget all 2 saved places?')).toBeVisible();
	await panel.getByRole('button', { name: 'Keep them' }).click();
	expect(Object.keys((await storedPlaces(page)) as object)).toHaveLength(2);
	await panel.getByRole('button', { name: 'Forget all saved places' }).click();
	await panel.getByRole('button', { name: 'Forget all' }).click();
	await expect(panel.getByText('No works have a saved place.')).toBeVisible();
	await expect(panel.getByRole('button', { name: 'Forget all saved places' })).toBeDisabled();
	await expect(page.getByRole('link', { name: 'Continue reading' })).toHaveCount(0);
	expect(await storedPlaces(page)).toEqual({});
	expect(seen).toEqual([]);
});

test("a place saved in one tab shows in the device's other tabs", async ({ page, server }) => {
	const seen = await signedIn(page, server, 5);
	const { chaptered } = works(server);
	const other = await page.context().newPage();
	const otherSeen = problems(other);
	await other.goto('/');
	await expect(blurb(other, chaptered)).toBeVisible();
	await expect(blurb(other, chaptered).getByRole('link', { name: 'Continue reading' })).toHaveCount(0);

	await page.goto(`/works/${String(chaptered)}/chapters/2`);
	await expect(page.locator('#chapter-2 div.userstuff')).toBeVisible();
	await page.getByRole('button', { name: 'Save my place' }).click();
	await expect(blurb(other, chaptered).getByRole('link', { name: 'Continue reading' })).toBeVisible();
	expect(seen).toEqual([]);
	expect(otherSeen).toEqual([]);
});
