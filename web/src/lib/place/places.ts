// Saved reading places (docs/part4-ui.md stage 9b): per work, where "Save my place" was last
// pressed, kept per device in localStorage. They hold no fanwork, only work IDs and numbers.
// Pure functions, so they are unit-tested; state.svelte.ts keeps them as shared state.

/** The localStorage key. */
export const storageKey = 'ao3mirror.places';

/** How many places are kept: the most recently saved ones. */
export const maxPlaces = 500;

/** The query param a Continue link adds: the reader then scrolls to the saved place. */
export const resumeParam = 'resume';

/** How deep an anchor's path goes into nested blocks (wrapper divs, lists, tables). */
export const maxAnchorDepth = 8;

/** The highest child index an anchor's path takes. */
const maxAnchorIndex = 1_000_000;

/** Which block of the chapter text was at the top of the screen (anchor.ts). */
export interface Anchor {
	/** Child indices from the chapter's text element down to the block. */
	path: number[];
	/** How far into that block the top of the screen was, 0 to 1. */
	fraction: number;
}

/** Where a work was being read. */
export interface Place {
	/** The view it was saved in: one chapter at a time, or the entire work. */
	view: 'chapter' | 'full';
	/** The chapter's position. */
	position: number;
	/**
	 * How far through the chapter the top of the screen was, 0 to 1: where the place goes when
	 * it has no anchor (the top was in the chapter's heading or notes) or the anchor no longer
	 * resolves (the text was mirrored again with changes).
	 */
	fraction: number;
	/** The block at the top of the screen, which stays put when the width or text size changes. */
	anchor?: Anchor;
	/** When it was saved, in ms since the epoch; the oldest go first past maxPlaces. */
	savedAt: number;
}

/** A fraction rounded to four places: under a pixel below 10000px, and short in storage. */
export function roundFraction(f: number): number {
	return Math.round(f * 10_000) / 10_000;
}

function isFraction(v: unknown): v is number {
	return typeof v === 'number' && v >= 0 && v <= 1;
}

/** The anchor `v` holds, or undefined when it isn't one. Only the known fields are kept. */
function parseAnchor(v: unknown): Anchor | undefined {
	if (typeof v !== 'object' || v === null) {
		return undefined;
	}
	const a: Partial<Record<keyof Anchor, unknown>> = v;
	if (
		!Array.isArray(a.path) ||
		a.path.length === 0 ||
		a.path.length > maxAnchorDepth ||
		!a.path.every((i) => Number.isSafeInteger(i) && i >= 0 && i <= maxAnchorIndex) ||
		!isFraction(a.fraction)
	) {
		return undefined;
	}
	return { path: [...(a.path as number[])], fraction: a.fraction };
}

/** Saved places by work ID. */
export type Places = ReadonlyMap<number, Place>;

function isCount(v: unknown): v is number {
	return typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
}

/** The place `v` holds, or undefined when it isn't one. Only the known fields are kept. */
function parsePlace(v: unknown): Place | undefined {
	if (typeof v !== 'object' || v === null) {
		return undefined;
	}
	const p: Partial<Record<keyof Place, unknown>> = v;
	if (
		(p.view !== 'chapter' && p.view !== 'full') ||
		!isCount(p.position) ||
		!isFraction(p.fraction) ||
		typeof p.savedAt !== 'number' ||
		!Number.isFinite(p.savedAt)
	) {
		return undefined;
	}
	// A malformed anchor is dropped on its own: the chapter fraction still places it.
	return placeOf(p.view, p.position, p.fraction, parseAnchor(p.anchor), p.savedAt);
}

/** A place of exactly these fields, the anchor copied, so nothing else is ever kept. */
function placeOf(
	view: Place['view'],
	position: number,
	fraction: number,
	anchor: Anchor | undefined,
	savedAt: number
): Place {
	return anchor === undefined
		? { view, position, fraction, savedAt }
		: { view, position, fraction, anchor: { path: [...anchor.path], fraction: anchor.fraction }, savedAt };
}

/** The places stored as `raw` (localStorage's value, or null). Anything unreadable is left out. */
export function parsePlaces(raw: string | null): Places {
	let stored: unknown;
	try {
		stored = raw === null ? undefined : JSON.parse(raw);
	} catch {
		stored = undefined;
	}
	const places = new Map<number, Place>();
	if (typeof stored !== 'object' || stored === null || Array.isArray(stored)) {
		return places;
	}
	for (const [key, value] of Object.entries(stored)) {
		const id = /^[1-9][0-9]{0,15}$/.test(key) ? Number(key) : undefined;
		const place = parsePlace(value);
		if (isCount(id) && place !== undefined) {
			places.set(id, place);
		}
	}
	return capped(places);
}

/** `places` with only the maxPlaces most recently saved. */
function capped(places: Places): Map<number, Place> {
	const newest = [...places].sort(([, a], [, b]) => b.savedAt - a.savedAt).slice(0, maxPlaces);
	return new Map(newest);
}

/** The stored form: each place's known fields only, so nothing else ever reaches storage. */
export function serializePlaces(places: Places): string {
	const out: Record<string, Place> = {};
	for (const [id, { view, position, fraction, anchor, savedAt }] of capped(places)) {
		out[String(id)] = placeOf(view, position, fraction, anchor, savedAt);
	}
	return JSON.stringify(out);
}

/** `places` with `place` saved for work `id` (and the oldest dropped past maxPlaces). */
export function withPlace(places: Places, id: number, place: Place): Places {
	const next = new Map(places);
	next.set(id, place);
	return capped(next);
}

/** `places` without work `id`'s. */
export function withoutPlace(places: Places, id: number): Places {
	const next = new Map(places);
	next.delete(id);
	return next;
}

/** One page of the saved places, most recently saved first (the reading list, stage 9c-b). */
export interface PlacesPage {
	/** The page shown: the one asked for, or the last when it is past the end. */
	page: number;
	/** How many pages the places fill; 1 when there are none. */
	pages: number;
	/** The page's places, in order. */
	rows: { id: number; place: Place }[];
}

/**
 * Page `page` (1-based) of `places`, `perPage` at a time, the most recently saved first (ties by
 * work ID, so the order is stable). A page past the end is the last one, so forgetting the last
 * page's places never leaves an empty page.
 */
export function placesPage(places: Places, page: number, perPage: number): PlacesPage {
	const newest = [...places]
		.sort(([idA, a], [idB, b]) => b.savedAt - a.savedAt || idA - idB)
		.map(([id, place]) => ({ id, place }));
	const pages = Math.max(1, Math.ceil(newest.length / perPage));
	const shown = Math.min(Math.max(1, page), pages);
	return { page: shown, pages, rows: newest.slice((shown - 1) * perPage, shown * perPage) };
}

/** A chapter's box on the page, relative to the viewport (getBoundingClientRect's). */
export interface ChapterBox {
	position: number;
	top: number;
	height: number;
}

/**
 * Where the line `y` (relative to the viewport) falls among `chapters` (in order): the last
 * chapter starting at or above it, and how far through that chapter the line is. A line above
 * every chapter is the first one's start; one below the last is its end.
 */
export function placeAt(
	chapters: readonly ChapterBox[],
	y: number
): { position: number; fraction: number } | undefined {
	let at: ChapterBox | undefined;
	for (const c of chapters) {
		if (at === undefined || c.top <= y) {
			at = c;
		}
	}
	if (at === undefined) {
		return undefined;
	}
	const fraction = at.height > 0 ? Math.min(1, Math.max(0, (y - at.top) / at.height)) : 0;
	return { position: at.position, fraction: roundFraction(fraction) };
}

/** How far to scroll (a delta for scrollBy) to put `fraction` of `box` at the viewport's top. */
export function scrollDelta(box: { top: number; height: number }, fraction: number): number {
	return box.top + fraction * box.height;
}

/** A place as a person reads it: "about 40% through". */
export function percentThrough(fraction: number): string {
	const pct = Math.round(fraction * 100);
	return pct === 0 ? 'at the start' : pct === 100 ? 'at the end' : `about ${String(pct)}% through`;
}
