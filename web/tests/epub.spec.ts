import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import type { Page } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';

import { expect, problems, type Server, test } from './fixtures';
import { signIn } from './signin';

// Downloading a work as an EPUB (docs/part4-ui.md stage 10a), built in the browser from the
// seeded works (internal/e2eseed). Each test signs the `epub` account in with its own recovery
// code.

function works(server: Server) {
	const [chaptered, oneShot, , hostile] = server.works;
	if (chaptered === undefined || oneShot === undefined || hostile === undefined) {
		throw new Error('the seed has fewer works than these tests expect');
	}
	return { chaptered, oneShot, hostile };
}

/** Signs in and starts collecting what the page logs: from here on there must be nothing. */
async function signedIn(page: Page, server: Server, code: number): Promise<string[]> {
	await signIn(page, server.accounts.epub, { recoveryCode: code });
	return problems(page);
}

/** A failed request, as the browser logs it. */
function failedLoad(status: number): string {
	return expect.stringMatching(
		new RegExp(`^console error: Failed to load resource: .* ${String(status)}`)
	) as unknown as string;
}

interface Epub {
	name: string;
	files: Record<string, Uint8Array>;
}

/** Clicks the button (Download EPUB, or Try again) and reads the EPUB it saves. */
async function download(page: Page, button = 'Download EPUB'): Promise<Epub> {
	const [saved] = await Promise.all([
		page.waitForEvent('download'),
		page.getByRole('button', { name: button }).click()
	]);
	const zip = new Uint8Array(await readFile(await saved.path()));
	await expect(page.getByText('EPUB saved.')).toBeVisible();
	return { name: saved.suggestedFilename(), files: unzipSync(zip) };
}

function text(epub: Epub, path: string): string {
	const f = epub.files[path];
	if (f === undefined) {
		throw new Error(`the EPUB has no ${path}`);
	}
	return strFromU8(f);
}

/** The book's pages, in their order in the zip. */
function pages(epub: Epub): string[] {
	return Object.keys(epub.files).filter((p) => p.endsWith('.xhtml') && p !== 'OEBPS/nav.xhtml');
}

test('downloads a chaptered work with its images, without its skin', async ({ page, server }) => {
	const seen = await signedIn(page, server, 0);
	const { chaptered } = works(server);
	await page.goto(`/works/${String(chaptered)}`);
	const epub = await download(page);

	expect(epub.name).toBe('Fixture Work Chaptered.epub');
	expect(Object.keys(epub.files)[0]).toBe('mimetype');
	expect(text(epub, 'mimetype')).toBe('application/epub+zip');
	expect(pages(epub)).toEqual([
		'OEBPS/preface.xhtml',
		'OEBPS/chapter-1.xhtml',
		'OEBPS/chapter-2.xhtml',
		'OEBPS/chapter-3.xhtml',
		'OEBPS/afterword.xhtml'
	]);
	const one = text(epub, 'OEBPS/chapter-1.xhtml');
	expect(one).toContain('Fixture emphasis.');
	expect(one).toContain('<h2 class="heading">Chapter 1: Fixture Chapter One</h2>');
	expect(Object.keys(epub.files)).toContain('OEBPS/toc.ncx');

	// The PNG goes in under its SHA-256; the SVG and the image still queued become notes.
	const images = Object.keys(epub.files).filter((p) => p.startsWith('OEBPS/images/'));
	expect(images).toHaveLength(1);
	const [png] = images;
	const bytes = epub.files[png ?? ''] ?? new Uint8Array();
	expect(png).toBe(`OEBPS/images/${createHash('sha256').update(bytes).digest('hex')}.png`);
	expect(one).toContain(`src="${(png ?? '').replace('OEBPS/', '')}"`);
	expect(one).toContain('[Image not mirrored: fixture shape]');
	expect(one).toContain('[Image not mirrored: fixture queued]');

	// The book's own stylesheet only: the work skin stays out.
	expect(Object.keys(epub.files).filter((p) => p.endsWith('.css'))).toEqual(['OEBPS/style.css']);
	expect(seen).toEqual([]);
});

test("a hostile work's payloads stay out of the EPUB", async ({ page, server }) => {
	const seen = await signedIn(page, server, 1);
	const { hostile } = works(server);
	await page.goto(`/works/${String(hostile)}`);
	const epub = await download(page);

	const payloads = text(epub, 'OEBPS/chapter-2.xhtml');
	expect(payloads).toContain('Fixture escape attempt');
	for (const path of Object.keys(epub.files)) {
		const f = text(epub, path);
		expect(f, path).not.toMatch(/<script|<iframe|onerror|javascript:|position:\s*fixed/i);
	}
	expect(await page.evaluate(() => (window as { __ao3mirrorXSS?: unknown }).__ao3mirrorXSS)).toBeUndefined();
	expect(seen).toEqual([]);
});

test('a one-shot is one page of text', async ({ page, server }) => {
	const seen = await signedIn(page, server, 2);
	const { oneShot } = works(server);
	await page.goto(`/works/${String(oneShot)}`);
	const epub = await download(page);

	expect(epub.name).toBe('Fixture Work One-Shot.epub');
	expect(pages(epub)).toEqual(['OEBPS/preface.xhtml', 'OEBPS/chapter-1.xhtml', 'OEBPS/afterword.xhtml']);
	// AO3's one-shot: the title as a hidden heading (for the contents), no chapter heading.
	const one = text(epub, 'OEBPS/chapter-1.xhtml');
	expect(one).toContain('<h2 class="toc-heading">Fixture Work One-Shot</h2>');
	expect(one).not.toContain('class="heading"');
	expect(seen).toEqual([]);
});

test('a work too large to fetch at once is fetched a chapter at a time', async ({ page, server }) => {
	const seen = await signedIn(page, server, 3);
	const { chaptered } = works(server);
	await page.goto(`/works/${String(chaptered)}/chapters/1`);
	await expect(page.locator('#chapter-1 div.userstuff')).toBeVisible();
	// As the API answers a work over its size cap (see work.spec.ts).
	await page.route(
		(url) => url.pathname === `/api/v1/works/${String(chaptered)}/chapters`,
		(route) =>
			route.fulfill({
				status: 422,
				contentType: 'application/problem+json',
				json: {
					type: 'https://github.com/rmb938/personal-aO3-mirror/blob/main/docs/api/problems.md#work-too-large',
					title: 'Work too large',
					status: 422,
					detail: 'Read this work one chapter at a time.'
				}
			})
	);
	const asked: string[] = [];
	page.on('request', (req) => {
		const path = new URL(req.url()).pathname;
		if (path.startsWith(`/api/v1/works/${String(chaptered)}/chapters/`)) {
			asked.push(path);
		}
	});
	const epub = await download(page);

	expect(asked).toEqual([1, 2, 3].map((p) => `/api/v1/works/${String(chaptered)}/chapters/${String(p)}`));
	expect(pages(epub)).toContain('OEBPS/chapter-3.xhtml');
	expect(seen).toEqual([failedLoad(422)]);
});

test("downloads a series' mirrored works in order, with a page for each part it lacks", async ({ page, server }) => {
	const seen = await signedIn(page, server, 5);
	const { chaptered, oneShot } = works(server);
	const [seriesId] = server.series;
	await page.goto(`/series/${String(seriesId)}`);
	// Seeded series 2001: parts 1 and 3 mirrored, 2 known but never fetched, 4 unknown.
	const epub = await download(page, 'Download series EPUB');

	expect(epub.name).toBe('Fixture Series Partial.epub');
	expect(Object.keys(epub.files)[0]).toBe('mimetype');
	const w = (id: number, file: string) => `OEBPS/w${String(id)}-${file}.xhtml`;
	expect(pages(epub)).toEqual([
		'OEBPS/preface.xhtml',
		w(chaptered, 'preface'),
		w(chaptered, 'chapter-1'),
		w(chaptered, 'chapter-2'),
		w(chaptered, 'chapter-3'),
		w(chaptered, 'afterword'),
		'OEBPS/part-2.xhtml',
		w(oneShot, 'preface'),
		w(oneShot, 'chapter-1'),
		w(oneShot, 'afterword'),
		'OEBPS/part-4.xhtml'
	]);
	const preface = text(epub, 'OEBPS/preface.xhtml');
	expect(preface).toContain('<h1>Fixture Series Partial</h1>');
	expect(preface).toContain('Fixture series notes.');
	expect(preface).toContain('Part 2</a> (not in the mirror)');
	const series = `https://archiveofourown.org/series/${String(seriesId)}`;
	expect(text(epub, 'OEBPS/part-2.xhtml')).toContain(`href="${series}"`);
	expect(text(epub, w(chaptered, 'chapter-1'))).toContain('<h2 class="heading">Chapter 1: Fixture Chapter One</h2>');
	expect(text(epub, 'OEBPS/content.opf')).toContain(`<dc:identifier id="book-id">${series}</dc:identifier>`);
	// The chaptered work's PNG, once.
	expect(Object.keys(epub.files).filter((p) => p.startsWith('OEBPS/images/'))).toHaveLength(1);
	expect(seen).toEqual([]);
});

test('a failed download says why and can be tried again', async ({ page, server }) => {
	const seen = await signedIn(page, server, 4);
	const { chaptered } = works(server);
	await page.goto(`/works/${String(chaptered)}`);
	// The EPUB's image requests fail (fetches; the page's own <img> loads go through).
	await page.route(
		(url) => url.pathname.startsWith('/api/v1/images/'),
		(route) =>
			route.request().resourceType() === 'fetch'
				? route.fulfill({
						status: 500,
						contentType: 'application/problem+json',
						json: { type: 'about:blank', title: 'Internal Server Error', status: 500 }
					})
				: route.continue()
	);
	await page.getByRole('button', { name: 'Download EPUB' }).click();
	await expect(page.getByRole('alert')).toContainText("Couldn't make the EPUB:");

	await page.unrouteAll();
	const epub = await download(page, 'Try again');
	expect(epub.name).toBe('Fixture Work Chaptered.epub');
	await expect(page.getByRole('alert')).toHaveCount(0);
	expect(seen).toEqual([failedLoad(500)]);
});
