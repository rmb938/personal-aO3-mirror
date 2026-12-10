import type { Page, Request } from '@playwright/test';

import { expect, problems, type Server, test } from './fixtures';
import { signIn } from './signin';

// The filter panel's count and date ranges, language and statuses (docs/part4-ui.md Part 4b
// stage 14c). The seed's works, newest update first:
//   Chaptered  4200 words, 120 kudos, 3400 hits, posted 2025-01-02, updated 2025-06-07
//   Anonymous   800 words,   7 kudos,  150 hits, posted 2025-05-06, updated 2025-05-06
//   One-Shot   1500 words,  40 kudos,  900 hits, posted 2025-04-05, updated 2025-04-05
//   Hostile    2100 words,  12 kudos,  300 hits, posted 2025-02-03, updated 2025-02-10
// All are in English and on AO3 (status ok). Each test signs the `range_filters` account in with
// its own recovery code.

/** Signs in and starts collecting what the page logs: from here on there must be nothing. */
async function signedIn(page: Page, server: Server, code: number): Promise<string[]> {
	await signIn(page, server.accounts.range_filters, { recoveryCode: code });
	return problems(page);
}

/** The titles of the blurbs shown, in order. */
function titles(page: Page) {
	return page.getByRole('article').getByRole('heading', { level: 2 });
}

function worksQuery(page: Page): Promise<Request> {
	return page.waitForRequest((req) => req.method() === 'QUERY' && new URL(req.url()).pathname === '/api/v1/works');
}

function filters(page: Page) {
	return page.getByRole('form', { name: 'Sort and filter' });
}

test('a word count and an update date narrow the list, and Back widens it again', async ({ page, server }) => {
	const seen = await signedIn(page, server, 0);
	const panel = filters(page);
	const words = panel.getByRole('group', { name: 'Word Count' });
	await words.getByLabel('From').fill('1000');
	await words.getByLabel('To').fill('2500');
	let req = worksQuery(page);
	await panel.getByRole('button', { name: 'Sort and filter' }).click();
	expect((await req).postDataJSON()).toEqual({ words: { min: 1000, max: 2500 } });
	await expect(page).toHaveURL('/?words_min=1000&words_max=2500');
	await expect(titles(page)).toHaveText([/Fixture Work One-Shot/, /Fixture Work Hostile/]);

	await panel.getByRole('group', { name: 'Date Updated' }).getByLabel('From').fill('2025-03-01');
	req = worksQuery(page);
	await panel.getByRole('button', { name: 'Sort and filter' }).click();
	expect((await req).postDataJSON()).toEqual({ words: { min: 1000, max: 2500 }, revised: { from: '2025-03-01' } });
	await expect(page).toHaveURL('/?words_min=1000&words_max=2500&revised_from=2025-03-01');
	await expect(titles(page)).toHaveText([/Fixture Work One-Shot/]);

	await page.goBack();
	await expect(titles(page)).toHaveCount(2);
	await expect(panel.getByRole('group', { name: 'Date Updated' }).getByLabel('From')).toHaveValue('');
	await expect(words.getByLabel('From')).toHaveValue('1000');
	expect(seen).toEqual([]);
});

test('a range whose ends cross is refused before it is sent', async ({ page, server }) => {
	const seen = await signedIn(page, server, 1);
	const panel = filters(page);
	const words = panel.getByRole('group', { name: 'Word Count' });
	await words.getByLabel('From').fill('3000');
	await words.getByLabel('To').fill('100');
	await panel.getByRole('button', { name: 'Sort and filter' }).click();
	await expect(panel.getByRole('alert')).toHaveText('From must not be more than To.');
	await expect(words.getByLabel('From')).toBeFocused();
	await expect(page).toHaveURL('/');

	// One under More filters opens it to show the message.
	await words.getByLabel('To').fill('');
	const more = panel.getByText('More filters');
	await more.click();
	const posted = panel.getByRole('group', { name: 'Date Posted' });
	await posted.getByLabel('From').fill('2025-05-01');
	await posted.getByLabel('To').fill('2025-04-01');
	await more.click();
	await expect(posted).toBeHidden();
	await panel.getByRole('button', { name: 'Sort and filter' }).click();
	await expect(panel.getByRole('alert')).toHaveText('From must not be after To.');
	await expect(posted.getByLabel('From')).toBeFocused();
	await expect(page).toHaveURL('/');
	expect(seen).toEqual([]);
});

test('language is matched exactly', async ({ page, server }) => {
	const seen = await signedIn(page, server, 2);
	const panel = filters(page);
	await panel.getByLabel('Language').fill(' English ');
	const req = worksQuery(page);
	await panel.getByRole('button', { name: 'Sort and filter' }).click();
	expect((await req).postDataJSON()).toEqual({ language: 'English' });
	await expect(page).toHaveURL('/?language=English');
	await expect(titles(page)).toHaveCount(server.works.length);

	await panel.getByLabel('Language').fill('Lorem');
	await panel.getByRole('button', { name: 'Sort and filter' }).click();
	await expect(page).toHaveURL('/?language=Lorem');
	await expect(page.getByText('No mirrored work matches these filters.')).toBeVisible();
	expect(seen).toEqual([]);
});

test('More filters holds the other counts, the posted date and the statuses', async ({ page, server }) => {
	const seen = await signedIn(page, server, 3);
	const panel = filters(page);
	const kudos = panel.getByRole('group', { name: 'Kudos' });
	await expect(kudos).toBeHidden();
	await panel.getByText('More filters').click();
	await kudos.getByLabel('To').fill('50');
	await panel.getByRole('group', { name: 'Hits' }).getByLabel('From').fill('200');
	const statuses = panel.getByRole('group', { name: 'Status on AO3' });
	// Ticked out of order, sent in the API's.
	await statuses.getByLabel('Deleted from AO3').check();
	await statuses.getByLabel('On AO3').check();
	const req = worksQuery(page);
	await panel.getByRole('button', { name: 'Sort and filter' }).click();
	expect((await req).postDataJSON()).toEqual({ statuses: ['ok', 'deleted'], kudos: { max: 50 }, hits: { min: 200 } });
	await expect(page).toHaveURL('/?status=ok&status=deleted&kudos_max=50&hits_min=200');
	await expect(titles(page)).toHaveText([/Fixture Work One-Shot/, /Fixture Work Hostile/]);

	// No seeded work is deleted.
	await statuses.getByLabel('On AO3').uncheck();
	await panel.getByRole('button', { name: 'Sort and filter' }).click();
	await expect(page).toHaveURL('/?status=deleted&kudos_max=50&hits_min=200');
	await expect(page.getByText('No mirrored work matches these filters.')).toBeVisible();
	expect(seen).toEqual([]);
});

test('a link with one of More filters opens it, and unusable ranges are left out', async ({ page, server }) => {
	const seen = await signedIn(page, server, 4);
	await page.goto('/?words_min=10&words_max=5&kudos_min=x&published_from=2025-02-01&status=gone');
	await expect(page).toHaveURL('/?published_from=2025-02-01');
	await expect(page.getByRole('status')).toHaveText(
		"Left out filters this link had that can't be used: status, words_min, words_max, kudos_min."
	);
	const panel = filters(page);
	await expect(panel.getByRole('group', { name: 'Date Posted' }).getByLabel('From')).toHaveValue('2025-02-01');
	await expect(titles(page)).toHaveText([/Fixture Work Anonymous/, /Fixture Work One-Shot/, /Fixture Work Hostile/]);
	expect(seen).toEqual([]);
});
