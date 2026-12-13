import { rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import type { Locator, Page } from '@playwright/test';

import { expectTotpSetup, shownRecoveryCodes } from './enroll';
import { expect, test } from './fixtures';
import { enterPassword, enterSecondFactor, expectSignedIn } from './signin';
import { totp } from './totp';

// Screenshots of every page and notable state, at desktop and phone width in light and dark
// mode, for pull requests that change the UI (CLAUDE.md "Dev workflow"; docs/part4-ui.md "E2E
// harness"). They run with the other end-to-end tests, so `make check` keeps web/screenshots/
// current, and CI keeps them as an artifact. Everything shown is the seed's synthetic content.
//
// A new page or state gets a shot here in the same change. The files are named
// <page>-<state>-<viewport>-<light|dark>.png; the directory is emptied first, so it never
// holds shots of states that are gone.
//
// They use the seeded `screenshots` account and the `signup_shots` and `reset_shots` links,
// which nothing else touches, and run in order.

const dir = fileURLToPath(new URL('../screenshots/', import.meta.url));

const viewports = {
	desktop: { width: 1280, height: 900 },
	phone: { width: 390, height: 844 }
} as const;

// The UI follows the system's color scheme (app.css), so each shot is taken in both.
const schemes = ['light', 'dark'] as const;

/**
 * Saves `name` at each viewport in each color scheme: the whole page, or just `part` of it.
 * `prepare` runs before each shot, for a state a resize can undo (a hover).
 */
async function shoot(page: Page, name: string, part?: Locator, prepare?: () => Promise<void>): Promise<void> {
	for (const [viewport, size] of Object.entries(viewports)) {
		await page.setViewportSize(size);
		for (const colorScheme of schemes) {
			await page.emulateMedia({ colorScheme });
			await prepare?.();
			const path = `${dir}${name}-${viewport}-${colorScheme}.png`;
			await (part === undefined ? page.screenshot({ path, fullPage: true }) : part.screenshot({ path }));
		}
	}
	await page.setViewportSize(viewports.desktop);
	await page.emulateMedia({ colorScheme: 'light' });
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
	await rm(dir, { recursive: true, force: true });
});

test('login and account pages', async ({ page, server }) => {
	const account = server.accounts.screenshots;

	// Login: the password step, then both second factors (a recovery code signs in, so the one
	// TOTP code this test types later is the account's first in its 30 s step).
	await page.goto('/login');
	await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
	await shoot(page, 'login-password');
	await enterPassword(page, account);
	await expect(page.getByLabel('Code from your authenticator app')).toBeVisible();
	await shoot(page, 'login-totp');
	await enterSecondFactor(page, account, { recoveryCode: 0 });
	await expectSignedIn(page, account);
	await expect(page.getByRole('heading', { level: 2 })).toHaveCount(server.works.length);
	await shoot(page, 'home');

	// Filtered from a link with one filter that can't be used: the notice, the matching works,
	// and the filter panel (opened behind its button on a phone).
	await page.goto('/?complete=1&sort=popularity');
	await expect(page.getByRole('status')).toContainText('sort');
	const filtersButton = page.getByRole('button', { name: 'Filters' });
	await shoot(page, 'home-filtered', undefined, async () => {
		if ((await filtersButton.isVisible()) && (await filtersButton.getAttribute('aria-expanded')) === 'false') {
			await filtersButton.click();
		}
	});

	// Tags to include and exclude as chips, with the picker's suggestions open.
	const one = server.tags['Fixture Freeform One'];
	const two = server.tags['Fixture Freeform Two'];
	if (one === undefined || two === undefined) {
		throw new Error('the seed has no Fixture Freeform tags');
	}
	await page.goto(`/?tag=${String(one)}&exclude_tag=${String(two)}`);
	const panel = page.getByRole('form', { name: 'Sort and filter' });
	const include = panel.getByRole('combobox', { name: 'Tags to include' });
	const suggestions = panel.getByRole('listbox', { name: 'Tags to include: matching tags' });
	await shoot(page, 'home-tag-filters', undefined, async () => {
		if ((await filtersButton.isVisible()) && (await filtersButton.getAttribute('aria-expanded')) === 'false') {
			await filtersButton.click();
		}
		await expect(panel.getByRole('list', { name: 'Tags to exclude' })).toHaveText(/Fixture Freeform Two/);
		await include.fill('');
		await include.fill('fixture fandom');
		await expect(suggestions.getByRole('option').first()).toBeVisible();
	});

	// The ranges, language and statuses: a link with one under More filters opens it, and a
	// range whose ends cross is refused.
	await page.goto('/?words_min=1000&revised_from=2025-01-01&language=English&kudos_min=10&status=ok');
	await expect(page.getByText('3 works', { exact: true })).toBeVisible();
	const words = panel.getByRole('group', { name: 'Word Count' });
	await shoot(page, 'home-range-filters', undefined, async () => {
		if ((await filtersButton.isVisible()) && (await filtersButton.getAttribute('aria-expanded')) === 'false') {
			await filtersButton.click();
		}
		await words.getByLabel('To').fill('500');
		await panel.getByRole('button', { name: 'Sort and filter' }).click();
		await expect(panel.getByRole('alert')).toHaveText('From must not be more than To.');
	});
	await page.goto('/');

	// The Fandoms page from the header, then the medium's fandoms.
	await page.getByRole('navigation', { name: 'Browse' }).getByRole('link', { name: 'Fandoms' }).click();
	await expect(page.getByRole('heading', { name: 'Fixture Media', level: 2 })).toBeVisible();
	await shoot(page, 'media');
	await page.getByRole('link', { name: 'Fixture Media', exact: true }).click();
	await expect(page.getByText('2 fandoms')).toBeVisible();
	await shoot(page, 'medium');
	await page.goBack();
	await page.goBack();

	// The tag and creator searches, each with a search run.
	await page.goto('/tags?name=fixture&type=Fandom&type=Character&canonical=1&sort=uses');
	await expect(page.getByRole('list', { name: 'Results' }).getByRole('listitem').first()).toBeVisible();
	await shoot(page, 'tags-search');
	await page.goto('/creators?name=fixture');
	await expect(page.getByRole('list', { name: 'Results' }).getByRole('listitem').first()).toBeVisible();
	await shoot(page, 'creators-search');

	// The read-only scraper pages: status, the sources, the active one and one waiting for
	// confirmation.
	await page.goto('/status');
	await expect(page.getByRole('table', { name: 'Recent failed jobs' })).toBeVisible();
	await shoot(page, 'status');
	await page.goto('/sources');
	await expect(page.getByRole('table', { name: 'Sources' })).toBeVisible();
	await shoot(page, 'sources');
	await page.goto(`/sources/${String(server.sources.active)}`);
	await expect(page.getByRole('table', { name: 'Recent jobs' })).toBeVisible();
	await shoot(page, 'source');
	await page.goto(`/sources/${String(server.sources.pending)}`);
	await expect(page.getByRole('status')).toBeVisible();
	await shoot(page, 'source-pending');
	// The jobs, filtered to the active source's, and its job waiting to retry.
	await page.goto(`/jobs?source_id=${String(server.sources.active)}`);
	await expect(page.getByText('Jobs of Tag: Fixture Fandom')).toBeVisible();
	await shoot(page, 'jobs');
	await page
		.getByRole('table', { name: 'Jobs' })
		.getByRole('row')
		.filter({ hasText: 'work 1602' })
		.getByRole('link')
		.first()
		.click();
	await expect(page.locator('dl.fields')).toContainText('Tag: Fixture Fandom');
	await shoot(page, 'job');
	// Adding a source: the form refusing a link with More options open, an add waiting for the
	// daemon, and a done one whose source waits for confirmation.
	await page.goto('/sources/new');
	await page.getByLabel('AO3 link', { exact: true }).fill('https://example.com/fixture');
	await page.getByText('More options').click();
	await page.getByLabel('Check for updates every').fill('5m');
	await page.getByRole('button', { name: 'Mirror it' }).click();
	await expect(page.getByLabel('AO3 link', { exact: true })).toBeFocused();
	await shoot(page, 'source-new');
	await page.goto(`/source-adds/${String(server.source_adds.queued)}`);
	await expect(page.getByText("Waiting for the mirror's daemon")).toBeVisible();
	await shoot(page, 'source-add-queued');
	await page.goto(`/source-adds/${String(server.source_adds.confirm)}`);
	await expect(page.getByRole('status')).toBeVisible();
	await shoot(page, 'source-add-confirm');
	// The home page's "Open an AO3 link" box, offering to mirror a work it doesn't have.
	await page.goto('/');
	await page.getByLabel('Open an AO3 link').fill('https://archiveofourown.org/works/1');
	await page.getByRole('button', { name: 'Open', exact: true }).click();
	await expect(page.getByText('Not in the mirror yet.')).toBeVisible();
	await shoot(page, 'open-link');

	// A work's first chapter, with the partial-series banner and the chapter's images.
	await page.getByRole('link', { name: 'Fixture Work Chaptered' }).click();
	await expect(page.getByRole('note')).toBeVisible();
	const square = page.getByRole('img', { name: 'fixture square' });
	await expect.poll(() => square.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
	await page.getByText('Chapter Index').click();
	await shoot(page, 'work');
	// The same chapter without the work's skin.
	await page.getByRole('button', { name: "Hide Creator's Style" }).click();
	await expect(page.getByRole('button', { name: "Show Creator's Style" })).toBeVisible();
	await shoot(page, 'work-style-hidden');
	await page.getByRole('button', { name: "Show Creator's Style" }).click();
	// The reader settings panel, open over the chapter.
	await page.getByRole('button', { name: 'Settings' }).click();
	await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
	await shoot(page, 'work-settings');
	await page.getByRole('button', { name: 'Close' }).click();
	// The work's actions after an EPUB download (the book itself: epub.spec.ts).
	const actions = page.locator('.work-actions');
	await Promise.all([page.waitForEvent('download'), actions.getByRole('button', { name: 'Download EPUB' }).click()]);
	await expect(actions.getByText('EPUB saved.')).toBeVisible();
	await shoot(page, 'work-epub-saved', actions);
	// The work's series page, from its metadata box: its parts with the missing ones, then its
	// EPUB (the book itself: epub.spec.ts).
	await page.locator('dl.meta').getByRole('link', { name: 'Fixture Series Partial' }).click();
	await expect(page.getByRole('heading', { name: 'Fixture Series Partial', level: 1 })).toBeVisible();
	await expect(page.getByText('Part 4: not in your mirror.')).toBeVisible();
	await shoot(page, 'series');
	const seriesActions = page.locator('p.actions').filter({ has: page.getByRole('button', { name: /series EPUB/ }) });
	await Promise.all([
		page.waitForEvent('download'),
		seriesActions.getByRole('button', { name: 'Download series EPUB' }).click()
	]);
	await expect(seriesActions.getByText('EPUB saved.')).toBeVisible();
	await shoot(page, 'series-epub-saved', seriesActions);
	await page.goBack();
	// A tag's page, from the metadata box: its related tags, then its works.
	await page.locator('dl.meta').getByRole('link', { name: 'Fixture Fandom' }).click();
	await expect(page.getByRole('heading', { name: 'Fixture Fandom', level: 1 })).toBeVisible();
	await expect(page.getByText('4 works')).toBeVisible();
	await shoot(page, 'tag');
	// A blurb's tags with one under the pointer (the relationship, whose grey it replaces).
	const blurbTags = page.getByRole('article', { name: 'Fixture Work Chaptered' }).getByRole('list', { name: 'Tags' });
	await shoot(page, 'tag-link-hover', blurbTags, async () => {
		await blurbTags.getByRole('link', { name: 'Fixture Character A/Fixture Character B' }).hover();
	});
	await page.mouse.move(0, 0);
	// A creator's page, from a blurb's byline (a pseud, so it names its login), and a
	// collection's, from a work's metadata box.
	await page
		.getByRole('article', { name: 'Fixture Work Hostile' })
		.getByRole('link', { name: 'fixture_pseud (fixture_coauthor)' })
		.click();
	await expect(page.getByRole('heading', { name: 'fixture_pseud', level: 1 })).toBeVisible();
	await expect(page.getByText('1 work', { exact: true })).toBeVisible();
	await shoot(page, 'creator');
	await page.getByRole('article').getByRole('link', { name: 'Fixture Work Hostile' }).click();
	await page.locator('dl.meta').getByRole('link', { name: 'Fixture Collection' }).click();
	await expect(page.getByRole('heading', { name: 'Fixture Collection', level: 1 })).toBeVisible();
	await expect(page.getByText('1 work', { exact: true })).toBeVisible();
	await shoot(page, 'collection');
	await page.goBack();
	await page.goBack();
	await page.goBack();
	await page.goBack();

	// The entire work: every chapter, and the work's end notes after them.
	await page.getByRole('link', { name: 'Entire Work' }).click();
	await expect(page.getByRole('region', { name: 'End Notes', exact: true })).toBeVisible();
	await shoot(page, 'work-entire');

	// A saved place: "Save my place" partway into chapter 2, then the first chapter's offer and
	// the home page's Continue link.
	await page.locator('#chapter-2').evaluate((el) => {
		window.scrollBy(0, el.getBoundingClientRect().top + el.clientHeight / 3);
	});
	await page.getByRole('button', { name: 'Save my place' }).click();
	await expect(page.getByRole('status')).toHaveText('Place saved');
	await shoot(page, 'work-place-saved', page.locator('.save-place'));
	await page.getByRole('link', { name: 'Chapter by Chapter' }).click();
	// The entire work offers the place too: wait for chapter 1 to replace it.
	await expect(page).toHaveURL(/\/chapters\/1$/);
	await expect(page.locator('#chapter-1 div.userstuff')).toBeVisible();
	const placeOffer = page.getByRole('region', { name: 'Your saved place' });
	await expect(placeOffer).toBeVisible();
	await shoot(page, 'work-place-offer', placeOffer);
	await page.getByRole('link', { name: 'ao3mirror' }).click();
	await expect(page.getByRole('link', { name: 'Continue reading' })).toBeVisible();
	await shoot(page, 'home-place');

	// Currently reading: that place, and an older one whose work isn't in the mirror.
	await page.evaluate(() => {
		const places = JSON.parse(localStorage.getItem('ao3mirror.places') ?? '{}') as Record<string, unknown>;
		places['900001'] = { view: 'chapter', position: 2, fraction: 0.5, savedAt: Date.parse('2026-11-20T18:30:00Z') };
		localStorage.setItem('ao3mirror.places', JSON.stringify(places));
	});
	await page.reload();
	await page.getByRole('link', { name: 'Currently reading' }).click();
	await expect(page.getByText('Work 900001 is no longer in your mirror.')).toBeVisible();
	await shoot(page, 'reading');

	// Account page.
	await page.getByRole('link', { name: 'Account' }).click();
	await expect(page.getByRole('region', { name: "Where you're signed in" }).getByRole('listitem')).toHaveCount(1);
	await shoot(page, 'account');

	// A refused new password (the policy is checked first, so this costs no attempt).
	const form = page.getByRole('region', { name: 'Change your password' });
	await form.getByLabel('Current password').fill(account.password);
	await form.getByLabel('New password', { exact: true }).fill(account.username);
	await form.getByLabel('New password again').fill(account.username);
	await form.getByLabel('Code from your authenticator app').fill('000000');
	await form.getByRole('button', { name: 'Change password' }).click();
	await expect(form.getByRole('alert')).toBeVisible();
	await shoot(page, 'account-password-refused', form);

	// New recovery codes, shown once.
	const recovery = page.getByRole('region', { name: 'Recovery codes', exact: true });
	await recovery.getByLabel('Code from your authenticator app').fill(totp(account.totp_secret));
	await recovery.getByRole('button', { name: 'Make new recovery codes' }).click();
	await expect(recovery.getByRole('list', { name: 'Recovery codes' }).getByRole('listitem')).toHaveCount(10);
	await shoot(page, 'account-recovery-codes', recovery);

	// Last, since it backs the account off: a wrong password at the login page.
	await page.getByRole('button', { name: 'Log out' }).click();
	await expect(page).toHaveURL('/login');
	await enterPassword(page, account, 'not-the-password');
	await expect(page.getByRole('alert')).toBeVisible();
	await shoot(page, 'login-wrong-password');
});

test('signup and reset pages', async ({ page, server }) => {
	// Signup: the form, the TOTP setup, the recovery codes.
	await page.goto(server.links.signup_shots);
	await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
	await shoot(page, 'signup-account');
	await page.getByLabel('Username').fill('e2e_shots_signup');
	await page.getByLabel('Password', { exact: true }).fill('fixture-shots-password-amet');
	await page.getByLabel('Password again').fill('fixture-shots-password-amet');
	await page.getByRole('button', { name: 'Continue' }).click();
	const secret = await expectTotpSetup(page, 'e2e_shots_signup');
	await shoot(page, 'signup-totp');
	await page.getByLabel('Code from your authenticator app').fill(totp(secret));
	await page.getByRole('button', { name: 'Create account' }).click();
	await shownRecoveryCodes(page);
	await shoot(page, 'signup-recovery-codes');

	// Reset (a link that replaces both): the form, the TOTP setup, the recovery codes.
	const account = server.accounts.reset_shots;
	await page.goto(server.links.reset_shots);
	await expect(page.getByRole('heading', { name: 'Reset your account' })).toBeVisible();
	await shoot(page, 'reset-both');
	await page.getByLabel('New password', { exact: true }).fill('fixture-shots-password-amet');
	await page.getByLabel('New password again').fill('fixture-shots-password-amet');
	await page.getByRole('button', { name: 'Continue' }).click();
	const resetSecret = await expectTotpSetup(page, account.username);
	await shoot(page, 'reset-totp');
	await page.getByLabel('Code from your authenticator app').fill(totp(resetSecret));
	await page.getByRole('button', { name: 'Reset account' }).click();
	await shownRecoveryCodes(page);
	await shoot(page, 'reset-recovery-codes');
});
