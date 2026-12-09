// The EPUB's files that aren't pages (docs/part4-ui.md stage 10a): which images go in, and the
// name the download is saved under. Pure functions, so they are unit-tested.

/** An image format the EPUB carries: its media type and file extension. */
export interface Raster {
	mediaType: 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';
	ext: 'jpg' | 'png' | 'gif' | 'webp';
}

const ascii = (s: string): number[] => Array.from(s, (c) => c.charCodeAt(0));

/** Each format's signature: bytes and where they start. */
const signatures: { raster: Raster; parts: { at: number; bytes: number[] }[] }[] = [
	{ raster: { mediaType: 'image/jpeg', ext: 'jpg' }, parts: [{ at: 0, bytes: [0xff, 0xd8, 0xff] }] },
	{
		raster: { mediaType: 'image/png', ext: 'png' },
		parts: [{ at: 0, bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] }]
	},
	{ raster: { mediaType: 'image/gif', ext: 'gif' }, parts: [{ at: 0, bytes: ascii('GIF87a') }] },
	{ raster: { mediaType: 'image/gif', ext: 'gif' }, parts: [{ at: 0, bytes: ascii('GIF89a') }] },
	{
		raster: { mediaType: 'image/webp', ext: 'webp' },
		parts: [
			{ at: 0, bytes: ascii('RIFF') },
			{ at: 8, bytes: ascii('WEBP') }
		]
	}
];

/**
 * The raster format `bytes` are in, by their signature (never the Content-Type the image's host
 * sent), or undefined for anything else. SVG is left out on purpose: some e-readers run the
 * script an SVG carries, which `<img>` in the browser never does.
 */
export function rasterType(bytes: Uint8Array): Raster | undefined {
	return signatures.find((s) => s.parts.every((p) => p.bytes.every((b, i) => bytes[p.at + i] === b)))?.raster;
}

/**
 * The longest file name stem kept, in characters as people see them (graphemes, so an emoji is
 * never cut in half), short enough that the name fits every file system.
 */
export const maxStem = 100;

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/**
 * The name an EPUB is saved under: the title, without characters file systems refuse or treat
 * specially, and `fallback` (`work-<id>`, `series-<id>`) when nothing is left.
 */
export function epubFilename(title: string, fallback: string): string {
	const cleaned = title
		// eslint-disable-next-line no-control-regex -- control characters are what it removes
		.replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
	const stem = Array.from(graphemes.segment(cleaned), (g) => g.segment)
		.slice(0, maxStem)
		.join('')
		.replace(/^[.\s]+|[.\s]+$/g, '');
	return `${stem === '' ? fallback : stem}.epub`;
}
