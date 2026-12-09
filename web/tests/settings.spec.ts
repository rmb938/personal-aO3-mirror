import type { Page } from '@playwright/test';

import { expect, problems, type Server, test } from './fixtures';
import { signIn } from './signin';

// The reader settings (docs/part4-ui.md stage 9a): the theme, the work text's size and the
// reading width, kept per device and applied before the page paints. Each test signs the
// `settings` account in with its own recovery code.

const lightBackground = 'rgb(255, 255, 255)';
const darkBackground = 'rgb(22, 22, 22)';

/** Signs in and starts collecting what the page logs: from here on there must be nothing. */
async function signedIn(page: Page, server: Server, code: number): Promise<string[]> {
	await signIn(page, server.accounts.settings, { recoveryCode: code });
	return problems(page);
}

/** Opens the settings panel from the header. */
async function openSettings(page: Page) {
	await page.getByRole('button', { name: 'Settings' }).click();
	const panel = page.locator('#reader-settings');
	await expect(panel.getByRole('heading', { name: 'Settings' })).toBeVisible();
	return panel;
}

/** The chaptered work's first chapter. */
function firstChapter(server: Server): string {
	const [chaptered] = server.works;
	if (chaptered === undefined) {
		throw new Error('the seed has no works');
	}
	return `/works/${String(chaptered)}/chapters/1`;
}

test('the theme overrides the system and is there before the page paints', async ({ page, server }) => {
	await page.emulateMedia({ colorScheme: 'light' });
	const seen = await signedIn(page, server, 0);
	const body = page.locator('body');
	await expect(body).toHaveCSS('background-color', lightBackground);

	const panel = await openSettings(page);
	await expect(panel.getByRole('radio', { name: 'System' })).toBeChecked();
	await panel.getByRole('radio', { name: 'Dark' }).check();
	await expect(body).toHaveCSS('background-color', darkBackground);

	// Kept as the three settings only: no fanwork, nothing else.
	const stored = await page.evaluate(() => localStorage.getItem('ao3mirror.settings'));
	expect(JSON.parse(stored ?? 'null')).toEqual({ theme: 'dark', textSize: '100', readingWidth: 'medium' });

	// After a reload the theme is on <html> when <body> first appears, before the app starts.
	// (The init script runs before <html> is parsed, so it watches the whole document.)
	await page.addInitScript(() => {
		new MutationObserver((_, observer) => {
			if (document.querySelector('body') !== null) {
				document.documentElement.setAttribute('data-theme-at-body', document.documentElement.dataset['theme'] ?? '');
				observer.disconnect();
			}
		}).observe(document, { childList: true, subtree: true });
	});
	await page.reload();
	await expect(page.getByRole('button', { name: 'Settings' })).toBeVisible();
	await expect(page.locator('html')).toHaveAttribute('data-theme-at-body', 'dark');
	await expect(body).toHaveCSS('background-color', darkBackground);

	// Light wins over a dark system, and System follows it again.
	await page.emulateMedia({ colorScheme: 'dark' });
	const again = await openSettings(page);
	await again.getByRole('radio', { name: 'Light' }).check();
	await expect(body).toHaveCSS('background-color', lightBackground);
	await again.getByRole('radio', { name: 'System' }).check();
	await expect(body).toHaveCSS('background-color', darkBackground);
	await again.getByRole('button', { name: 'Close' }).click();
	await expect(again).toBeHidden();
	expect(seen).toEqual([]);
});

test('the text size scales the work text and stops at either end', async ({ page, server }) => {
	const seen = await signedIn(page, server, 1);
	await page.goto(firstChapter(server));
	const frame = page.locator('.skin-frame');
	await expect(frame).toHaveCSS('font-size', '16px');
	// The navigation keeps the UI's size.
	const nav = page.getByRole('link', { name: 'Entire Work' });
	await expect(nav).toHaveCSS('font-size', '16px');

	const panel = await openSettings(page);
	const larger = panel.getByRole('button', { name: 'Larger text' });
	const smaller = panel.getByRole('button', { name: 'Smaller text' });
	await larger.click();
	await larger.click();
	await expect(panel.locator('output')).toHaveText('130%');
	await expect(frame).toHaveCSS('font-size', '20.8px');
	await expect(nav).toHaveCSS('font-size', '16px');

	await larger.click();
	await larger.click();
	await expect(panel.locator('output')).toHaveText('175%');
	await expect(larger).toBeDisabled();
	for (let i = 0; i < 5; i++) {
		await smaller.click();
	}
	await expect(panel.locator('output')).toHaveText('85%');
	await expect(smaller).toBeDisabled();
	await expect(frame).toHaveCSS('font-size', '13.6px');

	// Kept across a reload.
	await page.reload();
	await expect(page.locator('.skin-frame')).toHaveCSS('font-size', '13.6px');
	expect(seen).toEqual([]);
});

test('the reading width sets the measure of reading pages', async ({ page, server }) => {
	const seen = await signedIn(page, server, 2);
	await page.goto(firstChapter(server));
	const work = page.locator('article.work');
	await expect(work).toHaveCSS('max-width', '640px');

	const panel = await openSettings(page);
	const width = panel.getByRole('combobox', { name: 'Reading width' });
	await width.selectOption('Narrow');
	await expect(work).toHaveCSS('max-width', '512px');
	await width.selectOption('Wide');
	await expect(work).toHaveCSS('max-width', '832px');
	await width.selectOption('Full width');
	await expect(work).toHaveCSS('max-width', 'none');
	expect(seen).toEqual([]);
});

test('reset to defaults puts every setting back', async ({ page, server }) => {
	await page.emulateMedia({ colorScheme: 'light' });
	const seen = await signedIn(page, server, 4);
	await page.goto(firstChapter(server));
	const panel = await openSettings(page);
	const reset = panel.getByRole('button', { name: 'Reset to defaults' });
	await expect(reset).toBeDisabled();

	await panel.getByRole('radio', { name: 'Dark' }).check();
	await panel.getByRole('button', { name: 'Larger text' }).click();
	await panel.getByRole('combobox', { name: 'Reading width' }).selectOption('Wide');
	await reset.click();
	await expect(reset).toBeDisabled();
	await expect(panel.getByRole('radio', { name: 'System' })).toBeChecked();
	await expect(panel.locator('output')).toHaveText('100%');
	await expect(panel.getByRole('combobox', { name: 'Reading width' })).toHaveValue('medium');
	await expect(page.locator('body')).toHaveCSS('background-color', lightBackground);
	await expect(page.locator('.skin-frame')).toHaveCSS('font-size', '16px');
	await expect(page.locator('article.work')).toHaveCSS('max-width', '640px');
	expect(seen).toEqual([]);
});

test('the boot script is a content-hashed immutable asset', async ({ page }) => {
	const res = await page.request.get('/');
	const src = /<script src="(\/_app\/immutable\/settings-boot\.[0-9a-f]{16}\.js)"><\/script>/.exec(
		await res.text()
	)?.[1];
	expect(src).toBeDefined();
	const boot = await page.request.get(src ?? '');
	expect(boot.status()).toBe(200);
	expect(boot.headers()['cache-control']).toBe('public, max-age=31536000, immutable');
	expect((await page.request.get('/settings-boot.js')).status()).toBe(404);
});

test("a change in one tab applies in the device's other tabs", async ({ page, server }) => {
	await page.emulateMedia({ colorScheme: 'light' });
	const seen = await signedIn(page, server, 3);
	const other = await page.context().newPage();
	await other.emulateMedia({ colorScheme: 'light' });
	const otherSeen = problems(other);
	await other.goto(firstChapter(server));
	await expect(other.locator('.skin-frame')).toHaveCSS('font-size', '16px');

	const panel = await openSettings(page);
	await panel.getByRole('radio', { name: 'Dark' }).check();
	await panel.getByRole('button', { name: 'Larger text' }).click();
	await expect(other.locator('body')).toHaveCSS('background-color', darkBackground);
	await expect(other.locator('.skin-frame')).toHaveCSS('font-size', '18.4px');
	expect(seen).toEqual([]);
	expect(otherSeen).toEqual([]);
});
