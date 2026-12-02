// Downloading a work's EPUB (docs/part4-ui.md stage 10a): fetches the chapters' text and the
// work's images, builds the book in memory and hands it to the browser as a download. Nothing
// is stored: the book exists only as the downloaded file.

import { type Chapter, getChapter, getImage, getWorkChapters, type Work } from '#lib/api/api.gen.ts';
import { problemSlug } from '#lib/api/problem.ts';
import { describeFailure } from '#lib/auth/messages.ts';
import { imageMap } from '#lib/sanitize/html.ts';

import { type BookImage, buildEpub } from './build.ts';
import { epubFilename, rasterType } from './files.ts';

/** How far a download has got, for the button to show. */
export type Progress =
	| { step: 'chapters'; done: number; total: number }
	| { step: 'images'; done: number; total: number }
	| { step: 'building' };

/** How a download ended. */
export type Outcome =
	| { kind: 'saved'; filename: string }
	/** The session is gone (a 401): the layout is already on its way to the login page. */
	| { kind: 'signed-out' }
	| { kind: 'failed'; text: string };

/** A request the API refused: the outcome to end with. */
class Refused extends Error {
	constructor(readonly outcome: Outcome) {
		super('refused');
	}
}

function refused(res: { status: number; data: unknown; headers: Headers }, notFound: string): Refused {
	if (res.status === 401) {
		return new Refused({ kind: 'signed-out' });
	}
	if (res.status === 404) {
		return new Refused({ kind: 'failed', text: notFound });
	}
	return new Refused({ kind: 'failed', text: describeFailure(res, '').text });
}

/**
 * The work's chapters with their text: all at once, or, for a work the API finds too large for
 * that, one at a time (as the reader falls back to).
 */
async function fetchChapters(work: Work, progress: (p: Progress) => void): Promise<Chapter[]> {
	const total = work.chapters.length;
	progress({ step: 'chapters', done: 0, total });
	const all = await getWorkChapters(work.id);
	if (all.status === 200) {
		return all.data.chapters;
	}
	if (all.status !== 422 || problemSlug(all.data) !== 'work-too-large') {
		throw refused(all, "This work isn't in your mirror any more.");
	}
	const chapters: Chapter[] = [];
	for (const ref of work.chapters) {
		const res = await getChapter(work.id, ref.position);
		if (res.status !== 200) {
			throw refused(res, "One of this work's chapters isn't in your mirror any more.");
		}
		chapters.push(res.data);
		progress({ step: 'chapters', done: chapters.length, total });
	}
	return chapters;
}

/**
 * The work's downloaded images that the book can carry (JPEG, PNG, GIF, WebP, by their bytes),
 * by SHA-256. One that is gone, or in another format, is left out: the book shows the
 * not-mirrored note in its place, as the page does for an image that isn't downloaded.
 */
async function fetchImages(work: Work, progress: (p: Progress) => void): Promise<Map<string, BookImage>> {
	const shas = [...new Set(imageMap(work.images).values())];
	const out = new Map<string, BookImage>();
	progress({ step: 'images', done: 0, total: shas.length });
	for (const [i, sha] of shas.entries()) {
		const res = await getImage(sha);
		if (res.status === 200) {
			const bytes = new Uint8Array(await res.data.arrayBuffer());
			const raster = rasterType(bytes);
			if (raster !== undefined) {
				out.set(sha, { bytes, raster });
			}
		} else if (res.status !== 404) {
			throw refused(res, '');
		}
		progress({ step: 'images', done: i + 1, total: shas.length });
	}
	return out;
}

/** Hands `bytes` to the browser as a download named `filename`. */
function save(bytes: Uint8Array<ArrayBuffer>, filename: string): void {
	const url = URL.createObjectURL(new Blob([bytes], { type: 'application/epub+zip' }));
	const a = document.createElement('a');
	a.href = url;
	a.download = filename;
	a.click();
	// After the click has started the download; revoking at once can cancel it in some browsers.
	setTimeout(() => {
		URL.revokeObjectURL(url);
	}, 60_000);
}

/**
 * Builds the work's EPUB and saves it. Throws only when the server can't be reached (the
 * caller shows that); everything the API answers ends in an Outcome.
 */
export async function downloadEpub(work: Work, progress: (p: Progress) => void): Promise<Outcome> {
	try {
		const chapters = await fetchChapters(work, progress);
		const images = await fetchImages(work, progress);
		progress({ step: 'building' });
		// A frame, so the "Building" note shows before the (synchronous) build holds the page.
		await new Promise(requestAnimationFrame);
		const filename = epubFilename(work.title, work.id);
		save(buildEpub({ work, chapters, images, made: new Date() }), filename);
		return { kind: 'saved', filename };
	} catch (err) {
		if (err instanceof Refused) {
			return err.outcome;
		}
		throw err;
	}
}
