import { describe, expect, it } from 'vitest';

import {
	maxPlaces,
	parsePlaces,
	percentThrough,
	type Place,
	placeAt,
	placesPage,
	scrollDelta,
	serializePlaces,
	withoutPlace,
	withPlace
} from './places.ts';

const place: Place = { view: 'chapter', position: 3, fraction: 0.25, savedAt: 1000 };

describe('parsePlaces', () => {
	it('gives no places for nothing stored or anything unreadable', () => {
		for (const raw of [null, '', 'not json', '"x"', '[]', '[{"view":"chapter"}]', 'null', '42']) {
			expect(parsePlaces(raw).size).toBe(0);
		}
	});

	it('keeps valid places and leaves out the rest', () => {
		const raw = JSON.stringify({
			'12': place,
			'13': { ...place, view: 'full', extra: 'x' },
			'0': place,
			'-4': place,
			'1.5': place,
			'012': place,
			abc: place,
			'99999999999999999': place,
			'20': { ...place, view: 'sideways' },
			'21': { ...place, position: 0 },
			'22': { ...place, position: 2.5 },
			'23': { ...place, fraction: 1.5 },
			'24': { ...place, fraction: -0.1 },
			'25': { ...place, fraction: '0.5' },
			'26': { ...place, savedAt: null },
			'27': 'chapter 3'
		});
		const places = parsePlaces(raw);
		expect([...places.keys()].sort()).toEqual([12, 13]);
		expect(places.get(13)).toEqual({ view: 'full', position: 3, fraction: 0.25, savedAt: 1000 });
	});

	it('keeps a valid anchor, and drops a malformed one but not its place', () => {
		const anchor = { path: [0, 12], fraction: 0.5 };
		const raw = JSON.stringify({
			'1': { ...place, anchor },
			'2': { ...place, anchor: { ...anchor, extra: 'x' } },
			'3': { ...place, anchor: { path: [], fraction: 0.5 } },
			'4': { ...place, anchor: { path: [0, 1, 2, 3, 4, 5, 6, 7, 8], fraction: 0.5 } },
			'5': { ...place, anchor: { path: [-1], fraction: 0.5 } },
			'6': { ...place, anchor: { path: [1.5], fraction: 0.5 } },
			'7': { ...place, anchor: { path: ['1'], fraction: 0.5 } },
			'8': { ...place, anchor: { path: [1], fraction: 2 } },
			'9': { ...place, anchor: { path: [2_000_000], fraction: 0.5 } },
			'10': { ...place, anchor: 'p 12' }
		});
		const places = parsePlaces(raw);
		expect(places.get(1)).toEqual({ ...place, anchor });
		expect(places.get(2)).toEqual({ ...place, anchor });
		for (let id = 3; id <= 10; id++) {
			expect(places.get(id)).toEqual(place);
		}
	});

	it('reads back what serializePlaces stores, and nothing more', () => {
		const places = new Map([[7, { ...place, extra: 'x' } as Place]]);
		const raw = serializePlaces(places);
		expect(JSON.parse(raw)).toEqual({ '7': place });
		expect(parsePlaces(raw)).toEqual(new Map([[7, place]]));

		const anchored = { ...place, anchor: { path: [3], fraction: 0.1, extra: 'x' } } as Place;
		expect(JSON.parse(serializePlaces(new Map([[8, anchored]])))).toEqual({
			'8': { ...place, anchor: { path: [3], fraction: 0.1 } }
		});
	});

	it('keeps only the most recently saved', () => {
		let places = parsePlaces(null);
		for (let i = 1; i <= maxPlaces + 3; i++) {
			places = withPlace(places, i, { ...place, savedAt: i });
		}
		expect(places.size).toBe(maxPlaces);
		expect(places.has(3)).toBe(false);
		expect(places.has(4)).toBe(true);
		expect(places.has(maxPlaces + 3)).toBe(true);

		const many: Record<string, Place> = {};
		for (let i = 1; i <= maxPlaces + 1; i++) {
			many[String(i)] = { ...place, savedAt: i };
		}
		const parsed = parsePlaces(JSON.stringify(many));
		expect(parsed.size).toBe(maxPlaces);
		expect(parsed.has(1)).toBe(false);
	});
});

describe('withPlace and withoutPlace', () => {
	it('replace and remove a work without changing the original', () => {
		const one = withPlace(new Map(), 5, place);
		const two = withPlace(one, 5, { ...place, position: 4 });
		expect(one.get(5)?.position).toBe(3);
		expect(two.get(5)?.position).toBe(4);
		const none = withoutPlace(two, 5);
		expect(none.size).toBe(0);
		expect(two.size).toBe(1);
	});
});

describe('placesPage', () => {
	// Works 1 to 5, saved in the order 3, 1, 5, 2 (2 and 4 at the same time).
	const places = new Map([
		[1, { ...place, savedAt: 40 }],
		[2, { ...place, savedAt: 10 }],
		[3, { ...place, savedAt: 50 }],
		[4, { ...place, savedAt: 10 }],
		[5, { ...place, savedAt: 30 }]
	]);
	const ids = (p: { rows: { id: number }[] }) => p.rows.map((r) => r.id);

	it('pages the places most recently saved first, ties by work ID', () => {
		expect(placesPage(places, 1, 2)).toMatchObject({ page: 1, pages: 3 });
		expect(ids(placesPage(places, 1, 2))).toEqual([3, 1]);
		expect(ids(placesPage(places, 2, 2))).toEqual([5, 2]);
		expect(ids(placesPage(places, 3, 2))).toEqual([4]);
		expect(placesPage(places, 1, 2).rows[0]?.place).toBe(places.get(3));
	});

	it('shows the last page for one past the end, and the first for one before it', () => {
		expect(placesPage(places, 9, 2)).toMatchObject({ page: 3, pages: 3 });
		expect(placesPage(places, 0, 2)).toMatchObject({ page: 1 });
	});

	it('is one empty page with no places', () => {
		expect(placesPage(new Map(), 4, 20)).toEqual({ page: 1, pages: 1, rows: [] });
	});
});

describe('placeAt', () => {
	const chapters = [
		{ position: 1, top: -1500, height: 1000 },
		{ position: 2, top: -500, height: 1000 },
		{ position: 4, top: 500, height: 400 }
	];

	it('finds the chapter at the line and how far through it is', () => {
		expect(placeAt(chapters, 0)).toEqual({ position: 2, fraction: 0.5 });
		expect(placeAt(chapters, 600)).toEqual({ position: 4, fraction: 0.25 });
	});

	it('takes the first chapter for a line above them all, and the end below the last', () => {
		expect(placeAt(chapters, -2000)).toEqual({ position: 1, fraction: 0 });
		expect(placeAt(chapters, 5000)).toEqual({ position: 4, fraction: 1 });
	});

	it('rounds to four places, and handles an empty chapter or none', () => {
		expect(placeAt([{ position: 1, top: -1, height: 3 }], 0)).toEqual({ position: 1, fraction: 0.3333 });
		expect(placeAt([{ position: 1, top: -10, height: 0 }], 0)).toEqual({ position: 1, fraction: 0 });
		expect(placeAt([], 0)).toBeUndefined();
	});
});

describe('scrollDelta', () => {
	it('puts the fraction of the box at the top', () => {
		expect(scrollDelta({ top: 300, height: 1000 }, 0.5)).toBe(800);
		expect(scrollDelta({ top: -200, height: 1000 }, 0)).toBe(-200);
	});
});

describe('percentThrough', () => {
	it('reads as a person would say it', () => {
		expect(percentThrough(0)).toBe('at the start');
		expect(percentThrough(0.004)).toBe('at the start');
		expect(percentThrough(0.4)).toBe('about 40% through');
		expect(percentThrough(1)).toBe('at the end');
	});
});
