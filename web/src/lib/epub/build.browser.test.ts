// Runs in headless Chromium (vite.config.ts, the browser project): the book's pages are built
// with the real DOM, XMLSerializer and the HTML sanitizer. All content here is fixture text.
// The layout checked is AO3's download (otwarchive app/views/downloads).

import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import type { Chapter, Work } from '#lib/api/api.gen.ts';

import { ao3WorkUrl, type Book, type BookImage, buildEpub, epubFiles } from './build.ts';

const shaPNG = 'a'.repeat(64);
const shaSVG = 'b'.repeat(64);
const png: BookImage = {
	bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]),
	raster: { mediaType: 'image/png', ext: 'png' }
};

function work(over: Partial<Work> = {}): Work {
	return {
		id: 1001,
		status: 'ok',
		title: 'Fixture Title 1',
		creators: [
			{ id: 1, user: 'fixture_author', pseud: 'fixture_author' },
			{ id: 2, user: 'another_user', pseud: 'Another Pseud' }
		],
		anonymous: false,
		restricted: false,
		summary_html: '<p>Lorem <em>ipsum</em> summary.</p>',
		notes_html: '<p>Lorem notes.</p>',
		end_notes_html: '<p>Lorem end notes.</p>',
		language: 'Fixture Language',
		words: 1234,
		chapters_posted: 2,
		chapters_expected: 3,
		complete: false,
		published_on: '2025-01-02',
		revised_on: '2025-03-04',
		stats: { kudos: 5, hits: 60, comments: 7, bookmarks: 8 },
		tags: [
			{ id: 11, name: 'Fixture Rating', type: 'Rating' },
			{ id: 12, name: 'Fixture Fandom', type: 'Fandom' },
			{ id: 13, name: 'Fixture Freeform', type: 'Freeform' },
			{ id: 14, name: 'Fixture Media', type: 'Media' }
		],
		series: [
			{
				id: 21,
				title: 'Fixture Series',
				position: 2,
				complete_locally: true,
				works_total: 2,
				works_mirrored: 2,
				missing_positions: [],
				missing_work_ids: []
			}
		],
		collections: [{ id: 31, name: 'fixture_collection', title: 'Fixture Collection' }],
		chapters: [{ position: 1, title: 'Fixture Chapter One' }, { position: 2 }],
		images: [
			{ src_url: 'https://img.example.test/square.png', sha256: shaPNG, status: 'ok' },
			{ src_url: 'https://img.example.test/shape.svg', sha256: shaSVG, status: 'ok' },
			{ src_url: 'https://img.example.test/unused.png', sha256: 'c'.repeat(64), status: 'ok' }
		],
		last_fetched_at: '2025-03-05T00:00:00Z',
		...over
	};
}

const chapters: Chapter[] = [
	{
		position: 1,
		title: 'Fixture Chapter One',
		summary_html: '<p>Lorem chapter summary.</p>',
		notes_html: '<p>Lorem chapter notes.</p>',
		end_notes_html: '<p>Lorem chapter end notes.</p>',
		body_html:
			'<p>Lorem ipsum<sup><a href="#fn1">1</a></sup>.</p>' +
			'<p><img src="https://img.example.test/square.png" alt="fixture square"></p>' +
			'<p><img src="https://img.example.test/shape.svg" alt="fixture shape"></p>' +
			'<p><a name="fn1">1</a> Lorem footnote.</p><p id="fn1">Lorem duplicate id.</p>'
	},
	{
		position: 2,
		body_html:
			'<p>Dolor\u0001\u000b sit￾ amet \ud800.</p>' +
			'<script>alert(1)</script><p onclick="alert(1)">Lorem <a href="javascript:alert(1)">x</a></p>' +
			'<iframe src="https://example.test/"></iframe><p>&amp; &lt;b&gt; "quoted"</p>'
	}
];

const made = new Date('2026-12-02T10:11:12.345Z');

function book(over: Partial<Book> = {}): Book {
	return { work: work(), chapters, images: new Map([[shaPNG, png]]), made, ...over };
}

function text(files: Map<string, string | Uint8Array>, path: string): string {
	const f = files.get(path);
	if (typeof f !== 'string') {
		throw new Error(`no text file ${path}`);
	}
	return f;
}

/** A file parsed as XML; fails the test when it isn't well-formed. */
function parseXml(xml: string, type: DOMParserSupportedType = 'application/xhtml+xml'): Document {
	const doc = new DOMParser().parseFromString(xml, type);
	expect(doc.querySelector('parsererror'), xml.slice(0, 500)).toBeNull();
	return doc;
}

function page(files: Map<string, string | Uint8Array>, name: string): Document {
	return parseXml(text(files, `OEBPS/${name}`));
}

const opfNS = 'http://www.idpf.org/2007/opf';
const dcNS = 'http://purl.org/dc/elements/1.1/';

function opf(files: Map<string, string | Uint8Array>): Document {
	return parseXml(text(files, 'OEBPS/content.opf'), 'application/xml');
}

/** Each `dt`'s text and its `dd`'s. */
function pairs(doc: Document): (string | null | undefined)[][] {
	return [...doc.querySelectorAll('dl.tags > dt')].map((dt) => [dt.textContent, dt.nextElementSibling?.textContent]);
}

describe('buildEpub', () => {
	it('starts with the mimetype entry, stored and without extra fields (OCF)', () => {
		const zip = buildEpub(book());
		const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
		expect(view.getUint32(0, true)).toBe(0x04034b50); // a local file header
		expect(view.getUint16(8, true)).toBe(0); // stored
		const nameLength = view.getUint16(26, true);
		expect(view.getUint16(28, true)).toBe(0); // no extra field
		expect(strFromU8(zip.subarray(30, 30 + nameLength))).toBe('mimetype');
		expect(strFromU8(zip.subarray(30 + nameLength, 30 + nameLength + 20))).toBe('application/epub+zip');
	});

	it('zips every file', () => {
		const files = epubFiles(book());
		const unzipped = unzipSync(buildEpub(book()));
		expect(Object.keys(unzipped)).toEqual([...files.keys()]);
		expect(unzipped[`OEBPS/images/${shaPNG}.png`]).toEqual(png.bytes);
		expect(strFromU8(unzipped['OEBPS/chapter-1.xhtml'] ?? new Uint8Array())).toBe(text(files, 'OEBPS/chapter-1.xhtml'));
	});
});

describe('epubFiles', () => {
	it('writes every page, the package, the NCX and the container as well-formed XML', () => {
		const files = epubFiles(book());
		for (const [path, data] of files) {
			if (path.endsWith('.xhtml')) {
				parseXml(data as string);
			} else if (/\.(opf|ncx|xml)$/.test(path)) {
				parseXml(data as string, 'application/xml');
			}
		}
	});

	it('lists every file in the manifest, and the pages in the spine in reading order', () => {
		const files = epubFiles(book());
		const doc = opf(files);
		const items = [...doc.getElementsByTagNameNS(opfNS, 'item')];
		const hrefs = items.map((i) => `OEBPS/${i.getAttribute('href') ?? ''}`);
		const inBook = [...files.keys()].filter((p) => p.startsWith('OEBPS/') && p !== 'OEBPS/content.opf');
		expect(hrefs.toSorted()).toEqual(inBook.toSorted());
		const byId = new Map(items.map((i) => [i.getAttribute('id'), i.getAttribute('href')]));
		const spine = doc.getElementsByTagNameNS(opfNS, 'spine')[0];
		expect(spine?.getAttribute('toc')).toBe('ncx');
		const order = [...doc.getElementsByTagNameNS(opfNS, 'itemref')].map((r) => byId.get(r.getAttribute('idref')));
		expect(order).toEqual(['preface.xhtml', 'chapter-1.xhtml', 'chapter-2.xhtml', 'afterword.xhtml']);
		expect(items.find((i) => i.getAttribute('href') === 'nav.xhtml')?.getAttribute('properties')).toBe('nav');
	});

	it("describes the work as AO3 hands it to ebook-convert", () => {
		const doc = opf(epubFiles(book()));
		const dc = (name: string) => [...doc.getElementsByTagNameNS(dcNS, name)].map((e) => e.textContent);
		expect(dc('identifier')).toEqual([ao3WorkUrl(1001)]);
		expect(dc('title')).toEqual(['Fixture Title 1']);
		expect(dc('language')).toEqual(['und']);
		// Download#authors: the bylines, sorted, as one name.
		expect(dc('creator')).toEqual(['Another Pseud (another_user), fixture_author']);
		expect(dc('publisher')).toEqual(['Archive of Our Own']);
		expect(dc('subject')).toEqual(['Fanworks', 'Fixture Rating', 'Fixture Fandom', 'Fixture Freeform', 'Fixture Media']);
		expect(dc('description')).toEqual(['Lorem ipsum summary.']);
		expect(dc('date')).toEqual(['2025-03-04']); // the revised date
		const attr = (sel: string, name: string) => doc.querySelector(sel)?.getAttribute(name);
		expect(doc.querySelector('meta[property="dcterms:modified"]')?.textContent).toBe('2026-12-02T10:11:12Z');
		expect(attr('meta[name="calibre:series"]', 'content')).toBe('Fixture Series');
		expect(attr('meta[name="calibre:series_index"]', 'content')).toBe('2');
		expect(doc.querySelector('meta[property="belongs-to-collection"]')?.textContent).toBe('Fixture Series');
		expect(doc.querySelector('meta[refines="#series"][property="group-position"]')?.textContent).toBe('2');
	});

	it('names an anonymous work Anonymous', () => {
		const files = epubFiles(book({ work: work({ anonymous: true }) }));
		expect([...opf(files).getElementsByTagNameNS(dcNS, 'creator')].map((e) => e.textContent)).toEqual(['Anonymous']);
		expect(page(files, 'preface.xhtml').querySelector('.byline')?.textContent).toBe('by Anonymous');
	});

	it("opens with AO3's preface", () => {
		const doc = page(epubFiles(book()), 'preface.xhtml');
		expect(doc.querySelector('#preface > h2.toc-heading')?.textContent).toBe('Preface');
		const message = doc.querySelector('#preface > p.message');
		expect(message?.querySelector('b')?.textContent).toBe('Fixture Title 1');
		expect(message?.textContent).toBe(
			`Fixture Title 1Posted originally on the Archive of Our Own at ${ao3WorkUrl(1001)}.`
		);
		expect([...(message?.querySelectorAll('a') ?? [])].map((a) => a.getAttribute('href'))).toEqual([
			'https://archiveofourown.org/',
			ao3WorkUrl(1001)
		]);
		// Tag::VISIBLE only (no Media), "Additional Tags" even for one, and AO3's four stats.
		expect(pairs(doc)).toEqual([
			['Rating:', 'Fixture Rating'],
			['Fandom:', 'Fixture Fandom'],
			['Additional Tags:', 'Fixture Freeform'],
			['Language:', 'Fixture Language'],
			['Series:', 'Part 2 of Fixture Series'],
			['Collections:', 'Fixture Collection'],
			['Stats:', 'Published: 2025-01-02 Updated: 2025-03-04 Words: 1,234 Chapters: 2/3']
		]);
		const meta = doc.querySelector('#preface > div.meta');
		expect(meta?.querySelector(':scope > h1')?.textContent).toBe('Fixture Title 1');
		expect(meta?.querySelector(':scope > div.byline')?.textContent).toBe('by fixture_author, Another Pseud (another_user)');
		expect([...(meta?.querySelectorAll(':scope > p') ?? [])].map((p) => p.textContent)).toEqual(['Summary', 'Notes']);
		expect([...(meta?.querySelectorAll(':scope > blockquote.userstuff') ?? [])].map((b) => b.textContent)).toEqual([
			'Lorem ipsum summary.',
			'Lorem notes.'
		]);
		const link = meta?.querySelector(':scope > div.endnote-link');
		expect(link?.textContent).toBe('See the end of the work for more notes');
		expect(link?.querySelector('a')?.getAttribute('href')).toBe('afterword.xhtml#endnotes');
	});

	it("gives a chaptered work's chapters AO3's heading, summary, notes and end notes", () => {
		const files = epubFiles(book());
		const one = page(files, 'chapter-1.xhtml');
		expect(one.querySelector('title')?.textContent).toBe('Chapter 1: Fixture Chapter One');
		const group = one.querySelector('body > div#chapters.userstuff > div.meta.group');
		expect(group?.querySelector('h2.heading')?.textContent).toBe('Chapter 1: Fixture Chapter One');
		expect([...(group?.querySelectorAll(':scope > p') ?? [])].map((p) => p.textContent)).toEqual([
			'Chapter Summary',
			'Chapter Notes'
		]);
		const link = group?.querySelector('div.endnote-link');
		expect(link?.textContent).toBe('See the end of the chapter for more notes');
		expect(link?.querySelector('a')?.getAttribute('href')).toBe('#endnotes1');
		expect(one.querySelector('#chapters > div.userstuff')?.textContent).toContain('Lorem footnote.');
		const end = one.querySelector('#chapters > div.meta#endnotes1');
		expect(end?.querySelector('p')?.textContent).toBe('Chapter End Notes');
		expect(end?.querySelector('blockquote.userstuff')?.textContent).toBe('Lorem chapter end notes.');
		expect(page(files, 'chapter-2.xhtml').querySelector('h2.heading')?.textContent).toBe('Chapter 2');
	});

	it("puts a one-shot's text under its hidden title heading", () => {
		const oneShot = work({ chapters_posted: 1, chapters_expected: 1, chapters: [{ position: 1 }] });
		const files = epubFiles(book({ work: oneShot, chapters: [{ position: 1, body_html: '<p>Lorem one-shot.</p>' }] }));
		const doc = page(files, 'chapter-1.xhtml');
		expect(doc.querySelector('#chapters > h2.toc-heading')?.textContent).toBe('Fixture Title 1');
		expect(doc.querySelector('h2.heading, .meta')).toBeNull();
		expect(doc.querySelector('#chapters > div.userstuff')?.textContent).toBe('Lorem one-shot.');
	});

	it("ends with AO3's afterword: the work's end notes and the invitation to comment", () => {
		const doc = page(epubFiles(book()), 'afterword.xhtml');
		expect(doc.querySelector('#afterword > h2.toc-heading')?.textContent).toBe('Afterword');
		const notes = doc.querySelector('#afterword > div.meta > div#endnotes');
		expect(notes?.querySelector('p')?.textContent).toBe('End Notes');
		expect(notes?.querySelector('blockquote.userstuff')?.textContent).toBe('Lorem end notes.');
		const message = doc.querySelector('#afterword > p.message');
		expect(message?.textContent).toBe('Please drop by the Archive and comment to let the creator know if you enjoyed their work!');
		expect(message?.querySelector('a')?.getAttribute('href')).toBe(`${ao3WorkUrl(1001)}/comments/new`);
	});

	it('keeps the afterword without end notes, and the preface links to none', () => {
		const files = epubFiles(book({ work: work({ end_notes_html: undefined }) }));
		const after = page(files, 'afterword.xhtml');
		expect(after.querySelector('#endnotes, .meta')).toBeNull();
		expect(after.querySelector('p.message')).not.toBeNull();
		expect(page(files, 'preface.xhtml').querySelector('.endnote-link')).toBeNull();
	});

	const contents = [
		['preface.xhtml', 'Preface'],
		['chapter-1.xhtml', 'Chapter 1: Fixture Chapter One'],
		['chapter-2.xhtml', 'Chapter 2'],
		['afterword.xhtml', 'Afterword']
	];

	it('lists every page in the EPUB 3 table of contents', () => {
		const doc = page(epubFiles(book()), 'nav.xhtml');
		expect(doc.querySelector('nav')?.getAttributeNS('http://www.idpf.org/2007/ops', 'type')).toBe('toc');
		expect([...doc.querySelectorAll('nav a')].map((a) => [a.getAttribute('href'), a.textContent])).toEqual(contents);
	});

	it('lists every page in the EPUB 2 table of contents (toc.ncx)', () => {
		const doc = parseXml(text(epubFiles(book()), 'OEBPS/toc.ncx'), 'application/xml');
		expect(doc.querySelector('meta[name="dtb:uid"]')?.getAttribute('content')).toBe(ao3WorkUrl(1001));
		const points = [...doc.querySelectorAll('navPoint')];
		expect(points.map((p) => [p.querySelector('content')?.getAttribute('src'), p.querySelector('navLabel text')?.textContent])).toEqual(
			contents
		);
		expect(points.map((p) => p.getAttribute('playOrder'))).toEqual(['1', '2', '3', '4']);
	});

	it("styles the pages with AO3's download stylesheets", () => {
		const css = text(epubFiles(book()), 'OEBPS/style.css');
		expect(css).toContain('.toc-heading { display: none; }');
		expect(css).toContain('.meta dl.tags > dd { margin: 0 0 1em 1em; }');
		expect(css).toContain('.userstuff blockquote.userstuff { margin: 1em; }');
		expect(css).toContain('.userstuff div.userstuff { margin: 1em 0; }');
		// Each chapter is its own file already: a break at its top would offset the jump to it.
		expect(css).not.toMatch(/page-break|break-(before|after)/);
	});

	it('carries the images it has, and leaves a note for the rest', () => {
		const files = epubFiles(book());
		const doc = page(files, 'chapter-1.xhtml');
		expect([...doc.querySelectorAll('img')].map((i) => i.getAttribute('src'))).toEqual([`images/${shaPNG}.png`]);
		expect(doc.querySelector('.ao3m-missing-image')?.textContent).toBe('[Image not mirrored: fixture shape]');
		// Only the images a page uses go in, with their media type.
		expect([...files.keys()].filter((p) => p.includes('/images/'))).toEqual([`OEBPS/images/${shaPNG}.png`]);
		const item = opf(files).querySelector(`item[href="images/${shaPNG}.png"]`);
		expect(item?.getAttribute('media-type')).toBe('image/png');
	});

	it('sanitizes the work text as the page does', () => {
		const xhtml = text(epubFiles(book()), 'OEBPS/chapter-2.xhtml');
		const doc = parseXml(xhtml);
		expect(doc.querySelector('script, iframe, [onclick]')).toBeNull();
		expect(doc.querySelector('a:not([href])')?.textContent).toBe('x');
		expect(xhtml).not.toMatch(/javascript:/i);
		expect(doc.querySelectorAll('#chapters > div.userstuff p')[2]?.textContent).toBe('& <b> "quoted"');
	});

	it('drops characters XML cannot hold', () => {
		const doc = page(epubFiles(book()), 'chapter-2.xhtml');
		expect(doc.querySelector('#chapters > div.userstuff p')?.textContent).toBe('Dolor sit amet �.');
	});

	it('turns anchor names into ids and keeps each id once', () => {
		const doc = page(epubFiles(book()), 'chapter-1.xhtml');
		expect(doc.querySelector('[name]')).toBeNull();
		expect([...doc.querySelectorAll('#fn1')].map((e) => e.textContent)).toEqual(['1']);
	});
});
