import { describe, expect, it } from 'vitest';

import { epubFilename, maxStem, rasterType } from './files.ts';

const bytes = (...parts: (number[] | string)[]): Uint8Array =>
	new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? Array.from(p, (c) => c.charCodeAt(0)) : p)));

describe('rasterType', () => {
	it.each([
		['JPEG', bytes([0xff, 0xd8, 0xff, 0xe0, 0, 0]), 'image/jpeg', 'jpg'],
		['PNG', bytes([0x89], 'PNG', [0x0d, 0x0a, 0x1a, 0x0a, 0]), 'image/png', 'png'],
		['GIF87a', bytes('GIF87a', [1, 0]), 'image/gif', 'gif'],
		['GIF89a', bytes('GIF89a', [1, 0]), 'image/gif', 'gif'],
		['WebP', bytes('RIFF', [4, 0, 0, 0], 'WEBPVP8 '), 'image/webp', 'webp']
	])('knows %s by its signature', (_, b, mediaType, ext) => {
		expect(rasterType(b)).toEqual({ mediaType, ext });
	});

	it.each([
		['an SVG', bytes('<svg xmlns="http://www.w3.org/2000/svg"></svg>')],
		['an SVG with an XML declaration', bytes('<?xml version="1.0"?><svg/>')],
		['a RIFF that is not WebP', bytes('RIFF', [4, 0, 0, 0], 'WAVEfmt ')],
		['a truncated PNG', bytes([0x89], 'PNG')],
		['HTML', bytes('<html>')],
		['nothing', bytes()]
	])('leaves out %s', (_, b) => {
		expect(rasterType(b)).toBeUndefined();
	});
});

describe('epubFilename', () => {
	it('is the title', () => {
		expect(epubFilename('Fixture Title 1', 'work-7')).toBe('Fixture Title 1.epub');
	});

	it('drops characters file systems refuse', () => {
		expect(epubFilename('a/b\\c:d*e?f"g<h>i|j\u0000k\nl', 'work-7')).toBe('a b c d e f g h i j k l.epub');
	});

	it('trims dots and spaces at the ends and collapses runs of space', () => {
		expect(epubFilename('  ..lorem   ipsum..  ', 'work-7')).toBe('lorem ipsum.epub');
	});

	it('falls back to the name given', () => {
		expect(epubFilename(' ?? ', 'series-42')).toBe('series-42.epub');
		expect(epubFilename('...', 'work-42')).toBe('work-42.epub');
	});

	it('caps the length in graphemes, never cutting one in half', () => {
		const family = '👩‍👩‍👧'; // one grapheme of five code points
		const name = epubFilename(family.repeat(maxStem + 20), 'work-7');
		expect(name).toBe(`${family.repeat(maxStem)}.epub`);
	});
});
