// Downloading a work's EPUB (docs/part4-ui.md stage 10a) or a series' (stage 10b-b): fetches the
// chapters' text and the works' images, builds the book in memory and hands it to the browser as
// a download. Nothing is stored: the book exists only as the downloaded file.

import {
	type Chapter,
	getChapter,
	getImage,
	getSeries,
	getWork,
	getWorkChapters,
	listSeriesWorks,
	type Series,
	type Work,
	type WorkBlurb
} from '#lib/api/api.gen.ts';
import { problemSlug } from '#lib/api/problem.ts';
import { describeFailure } from '#lib/auth/messages.ts';
import { imageMap } from '#lib/sanitize/html.ts';

import { type BookImage, buildEpub, buildSeriesEpub, type SeriesPart } from './build.ts';
import { epubFilename, rasterType } from './files.ts';
import { type Slot, seriesSlots } from './series.ts';

/** How far a download has got, for the button to show. */
export type Progress =
	/** A series' works (their listing, then each work). */
	| { step: 'works'; done: number; total: number }
	/** A work's chapters; in a series' book, `part` is the work's part (its number, if known). */
	| { step: 'chapters'; done: number; total: number; part?: { position: number | undefined } }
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
async function fetchChapters(
	work: Work,
	progress: (p: Progress) => void,
	part?: { position: number | undefined }
): Promise<Chapter[]> {
	const total = work.chapters.length;
	progress({ step: 'chapters', done: 0, total, part });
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
		progress({ step: 'chapters', done: chapters.length, total, part });
	}
	return chapters;
}

/**
 * The work's downloaded images that the book can carry (JPEG, PNG, GIF, WebP, by their bytes),
 * by SHA-256. One that is gone, or in another format, is left out: the book shows the
 * not-mirrored note in its place, as the page does for an image that isn't downloaded.
 */
async function fetchImages(works: readonly Work[], progress: (p: Progress) => void): Promise<Map<string, BookImage>> {
	// Each image once, however many works embed it.
	const shas = [...new Set(works.flatMap((w) => [...imageMap(w.images).values()]))];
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
	return outcomeOf(async () => {
		const chapters = await fetchChapters(work, progress);
		const images = await fetchImages([work], progress);
		const filename = epubFilename(work.title, `work-${String(work.id)}`);
		await building(progress);
		save(buildEpub({ work, chapters, images, made: new Date() }), filename);
		return { kind: 'saved', filename };
	});
}

/** The most `listSeriesWorks` lists on a page. */
const perPage = 100;

/** Every stored work of the series, in part order, as listSeriesWorks lists them. */
async function fetchSeriesBlurbs(series: Series): Promise<WorkBlurb[]> {
	const blurbs: WorkBlurb[] = [];
	for (let page = 1; ; page++) {
		const res = await listSeriesWorks(series.id, { page, per_page: perPage });
		if (res.status !== 200) {
			throw refused(res, "This series isn't in your mirror any more.");
		}
		blurbs.push(...res.data.items);
		if (res.data.items.length < perPage || page * perPage >= res.data.total) {
			return blurbs;
		}
	}
}

/** Each part's text: a fetched work and its chapters, or the missing part it stands for. */
async function fetchParts(slots: readonly Slot[], progress: (p: Progress) => void): Promise<SeriesPart[]> {
	const works = slots.filter((s) => s.kind === 'work');
	const parts: SeriesPart[] = [];
	let fetched = 0;
	for (const slot of slots) {
		if (slot.kind === 'missing') {
			parts.push({ ...slot, fetched: false });
			continue;
		}
		progress({ step: 'works', done: fetched, total: works.length });
		const res = await getWork(slot.id);
		if (res.status !== 200) {
			throw refused(res, "One of this series' works isn't in your mirror any more.");
		}
		const work = res.data;
		fetched++;
		if (work.chapters.length === 0) {
			parts.push({ kind: 'missing', position: slot.position, work: { id: work.id, title: work.title }, fetched: true });
			continue;
		}
		const chapters = await fetchChapters(work, progress, { position: slot.position });
		parts.push({ kind: 'work', position: slot.position, work, chapters });
	}
	return parts;
}

/**
 * Builds the series' EPUB, every mirrored work in part order with a page for each part the
 * mirror lacks, and saves it. Throws only when the server can't be reached; everything the API
 * answers ends in an Outcome.
 */
export async function downloadSeriesEpub(seriesId: number, progress: (p: Progress) => void): Promise<Outcome> {
	return outcomeOf(async () => {
		const res = await getSeries(seriesId);
		if (res.status !== 200) {
			throw refused(res, "This series isn't in your mirror any more.");
		}
		const series = res.data;
		const blurbs = await fetchSeriesBlurbs(series);
		const parts = await fetchParts(seriesSlots(series, blurbs), progress);
		const works = parts.flatMap((p) => (p.kind === 'work' ? [p.work] : []));
		if (works.length === 0) {
			return { kind: 'failed', text: 'None of the works in this series is in your mirror with its text.' };
		}
		const images = await fetchImages(works, progress);
		const filename = epubFilename(series.title, `series-${String(series.id)}`);
		await building(progress);
		save(buildSeriesEpub({ series, parts, images, made: new Date() }), filename);
		return { kind: 'saved', filename };
	});
}

/** Says the book is being built, and gives the note a frame to show before the build holds the page. */
async function building(progress: (p: Progress) => void): Promise<void> {
	progress({ step: 'building' });
	await new Promise(requestAnimationFrame);
}

/** Runs a download, ending in its Outcome; a request the API refused ends in the refusal's. */
async function outcomeOf(run: () => Promise<Outcome>): Promise<Outcome> {
	try {
		return await run();
	} catch (err) {
		if (err instanceof Refused) {
			return err.outcome;
		}
		throw err;
	}
}
