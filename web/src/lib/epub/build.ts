// Builds a work's EPUB (docs/part4-ui.md stage 10a) in memory, laid out as AO3's own download:
// otwarchive renders app/views/downloads/show.html.erb (a preface, the chapters, an afterword)
// in its barebones layout and has Calibre's ebook-convert turn it into an EPUB, split at the
// preface, each chapter and the afterword, with public/stylesheets/ebooks.css added. This writes
// those pages with the same elements, ids, classes and words, and both stylesheets, read from
// otwarchive. Every page is an XHTML document built with the DOM and written by XMLSerializer,
// so no string is ever spliced into markup by hand, and the work's HTML goes through the same
// sanitizer as the page (sanitizeFragment), with its images pointing into the book. The work
// skin is left out, as AO3's download leaves it out.
//
// A series' book (stage 10b-b) has no AO3 counterpart: a preface after AO3's series page, then
// each work's pages as above, under a file-name prefix, and a short page for each part the
// mirror lacks, where that part would be.

import { strToU8, zipSync, type Zippable } from 'fflate';

import type { Chapter, Series, Work, WorkCreator, WorkImage, WorkTag } from '#lib/api/api.gen.ts';
import { imageMap, sanitizeFragment } from '#lib/sanitize/html.ts';
import { chapterHeading, isChaptered } from '#lib/work/chapters.ts';
import { chapterCount, creatorName, revisedLabel } from '#lib/work/meta.ts';

import type { Raster } from './files.ts';

/** A downloaded image the book carries: its bytes, in a format rasterType recognised. */
export interface BookImage {
	bytes: Uint8Array;
	raster: Raster;
}

/** What goes into a work's EPUB. */
export interface Book {
	work: Work;
	/** The work's chapters, with their text, in order. */
	chapters: readonly Chapter[];
	/** The images to carry, by SHA-256. Any other image becomes the not-mirrored note. */
	images: ReadonlyMap<string, BookImage>;
	/** When the book was made: its `dcterms:modified` and the zip entries' times. */
	made: Date;
}

const ns = {
	xhtml: 'http://www.w3.org/1999/xhtml',
	epub: 'http://www.idpf.org/2007/ops',
	opf: 'http://www.idpf.org/2007/opf',
	dc: 'http://purl.org/dc/elements/1.1/',
	ncx: 'http://www.daisy.org/z3986/2005/ncx/',
	xmlns: 'http://www.w3.org/2000/xmlns/'
} as const;

/** AO3's name and address, as its download links them (ArchiveConfig.APP_NAME, root_url). */
const archiveName = 'Archive of Our Own';
const archiveUrl = 'https://archiveofourown.org/';

/** The work's AO3 address: the book's identifier and the preface's link. The ID only, no content. */
export function ao3WorkUrl(id: number): string {
	return `${archiveUrl}works/${String(id)}`;
}

/** The series' AO3 address: a series book's identifier, and where a part it lacks is found. */
export function ao3SeriesUrl(id: number): string {
	return `${archiveUrl}series/${String(id)}`;
}

/**
 * The work's language for `dc:language`, which must be a BCP 47 tag. AO3 passes its language's
 * short code; the mirror stores only the language's name ("English"), so the book says "und"
 * (undetermined).
 */
const language = 'und';

/** The container file, which only points at the package document. */
const containerXml =
	'<?xml version="1.0" encoding="UTF-8"?>\n' +
	'<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">' +
	'<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>' +
	'</container>\n';

/**
 * AO3's download styles: the barebones layout's `<style>`, then ebooks.css (which ebook-convert
 * adds after it, so its rules win where both set something), then the page margins
 * ebook-convert gives a book by default (5pt). Our one addition is the not-mirrored image note.
 * Left out: the layout's `.meta h2 { page-break-before: always; }`. In AO3's one long page it
 * starts each chapter on a new page, and ebook-convert splits the book into files there. Our
 * chapters are already files of their own, so it would put a second break at the top of each:
 * a blank page, or a jump from the contents that lands off the chapter's start.
 */
const stylesheet = `@page { margin-top: 5pt; margin-bottom: 5pt; }
body { margin: 0 5pt; padding: 0; }

/* otwarchive app/views/layouts/barebones.html.erb */
p.message { text-align: center; }
.meta h1 { font-size: 1.5em; text-align: center; }
.meta h2 { font-size: 1.25em; text-align: center; }
.meta .byline { text-align: center; }
.meta dl.tags { border: 1px solid; padding: 1em; }
.meta dd { margin: -1em 0 0 10em; }
.meta .endnote-link { font-size: .8em; }
#afterword .meta dd { margin: 1em 0 0 1em; }
#chapters { font-family: "Nimbus Roman No9 L", "Times New Roman", serif; padding: 1em; }
.userstuff { font-family: "Nimbus Roman No9 L", "Times New Roman", serif; padding: 1em; }
.toc-heading { display: none; }

/* otwarchive public/stylesheets/ebooks.css */
.meta dl.tags { border: none; padding: 0; }
.meta dl.tags > dt, .meta dl.tags > dd { display: block; }
.meta dl.tags > dt { font-weight: bold; margin: 0; }
.meta dl.tags > dd { margin: 0 0 1em 1em; }
.meta dl.tags > dd:last-of-type { margin-bottom: 0; }
#chapters, .userstuff { font-family: serif; padding: 0; }
.userstuff blockquote.userstuff { margin: 1em; }
.userstuff div.userstuff { margin: 1em 0; }
img, embed, iframe, object { max-width: 100% !important; }
embed, iframe, object { border: none !important; }

/* ao3mirror: what is left where an image that isn't mirrored was */
.ao3m-missing-image { font-style: italic; }
`;

/**
 * Characters XML 1.0 can't hold. The HTML parser lets these control characters through, and one
 * left in a page would make the e-reader reject the whole page.
 */
// eslint-disable-next-line no-control-regex -- control characters are what it removes
const notXmlChars = /[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g;

/** A document written out as an XML file, without what XML can't hold. */
function xmlFile(doc: Document): string {
	const xml = new XMLSerializer().serializeToString(doc).toWellFormed().replace(notXmlChars, '');
	return `<?xml version="1.0" encoding="UTF-8"?>\n${xml}\n`;
}

/** A child for el(): a node, text, or nothing (left out). */
type Child = Node | string | undefined | false;

function present(children: readonly Child[]): (Node | string)[] {
	return children.filter((c) => c !== undefined && c !== false);
}

/** Turns the work's HTML into nodes of a page (the sanitizer, with the book's images). */
type Sanitize = (dirty: string) => DocumentFragment;

/** One XHTML page of the book. */
class Page {
	readonly doc: XMLDocument;
	readonly body: Element;

	constructor(
		title: string,
		private readonly sanitize: Sanitize
	) {
		const doctype = document.implementation.createDocumentType('html', '', '');
		this.doc = document.implementation.createDocument(ns.xhtml, 'html', doctype);
		const root = this.doc.documentElement;
		root.setAttributeNS(ns.xmlns, 'xmlns:epub', ns.epub);
		root.setAttribute('lang', language);
		root.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:lang', language);
		this.body = this.el('body');
		root.append(
			this.el('head', {}, this.el('title', {}, title), this.el('link', { rel: 'stylesheet', href: 'style.css' })),
			this.body
		);
	}

	el(tag: string, attrs: Record<string, string> = {}, ...children: Child[]): Element {
		const e = this.doc.createElementNS(ns.xhtml, tag);
		for (const [name, value] of Object.entries(attrs)) {
			e.setAttribute(name, value);
		}
		e.append(...present(children));
		return e;
	}

	/** Adds to the page's body. */
	add(...children: Child[]): void {
		this.body.append(...present(children));
	}

	/** The work's HTML in AO3's wrapper: `blockquote.userstuff` or `div.userstuff`. */
	userstuff(tag: 'blockquote' | 'div', dirty: string): Element {
		const wrapper = this.el(tag, { class: 'userstuff' });
		wrapper.append(this.doc.importNode(this.sanitize(dirty), true));
		return wrapper;
	}

	/** A label and its notes, as AO3's download sets them: a plain paragraph, then the quote. */
	labelled(label: string, dirty: string): Child[] {
		return [this.el('p', {}, label), this.userstuff('blockquote', dirty)];
	}

	/** AO3's "See the end of … for notes" link. */
	endNoteLink(of: string, href: string, more: boolean): Element {
		return this.el(
			'div',
			{ class: 'endnote-link' },
			`See the end of the ${of} for `,
			this.el('a', { href }, more ? 'more notes' : 'notes')
		);
	}

	/** The page as a file. */
	file(): string {
		fixIds(this.body);
		return xmlFile(this.doc);
	}
}

/**
 * Makes the work's anchors work in XHTML, which has no `<a name>`: an anchor's name becomes its
 * id (footnote links point at these), and only the first element with an id keeps it.
 */
function fixIds(body: Element): void {
	for (const a of body.querySelectorAll('a[name]')) {
		const name = a.getAttribute('name') ?? '';
		a.removeAttribute('name');
		if (!a.hasAttribute('id') && /^[A-Za-z_][\w.-]*$/.test(name)) {
			a.setAttribute('id', name);
		}
	}
	const seen = new Set<string>();
	for (const e of body.querySelectorAll('[id]')) {
		const id = e.getAttribute('id') ?? '';
		if (seen.has(id)) {
			e.removeAttribute('id');
		}
		seen.add(id);
	}
}

/** A page of the book: its file name, title (in the table of contents) and content. */
interface BookPage {
	name: string;
	title: string;
	content: string;
}

/** An entry in the table of contents: a page, and the entries nested under it. */
interface TocEntry {
	title: string;
	href: string;
	children: readonly TocEntry[];
}

/** A table of contents listing each page, in order, with nothing nested. */
function flatToc(pages: readonly BookPage[]): TocEntry[] {
	return pages.map((pg) => ({ title: pg.title, href: pg.name, children: [] }));
}

/** A work's pages: its preface, chapters and afterword, each file name after `prefix`. */
interface WorkPages {
	prefix: string;
	work: Work;
	chapters: readonly Chapter[];
}

function afterwordName(prefix: string): string {
	return `${prefix}afterword.xhtml`;
}

/**
 * The tag types AO3's download lists (Tag::VISIBLE), each with its name (the type's NAME,
 * pluralized for more than one tag; "Additional Tags" is already plural).
 */
const tagTypes: readonly { type: WorkTag['type']; one: string; many: string }[] = [
	{ type: 'Rating', one: 'Rating', many: 'Ratings' },
	{ type: 'ArchiveWarning', one: 'Archive Warning', many: 'Archive Warnings' },
	{ type: 'Category', one: 'Category', many: 'Categories' },
	{ type: 'Fandom', one: 'Fandom', many: 'Fandoms' },
	{ type: 'Relationship', one: 'Relationship', many: 'Relationships' },
	{ type: 'Character', one: 'Character', many: 'Characters' },
	{ type: 'Freeform', one: 'Additional Tags', many: 'Additional Tags' }
];

const count = new Intl.NumberFormat('en-US');

/** The byline as AO3 writes it: each pseud ("pseud (login)" when they differ), or Anonymous. */
function byline(work: Work): string {
	return work.anonymous || work.creators.length === 0 ? 'Anonymous' : work.creators.map(creatorName).join(', ');
}

/** AO3's _download_preface: where it was posted, the tags and stats, title, byline, summary, notes. */
function prefacePage({ prefix, work }: WorkPages, sanitize: Sanitize): BookPage {
	const p = new Page(work.title, sanitize);
	const url = ao3WorkUrl(work.id);

	const tags = p.el('dl', { class: 'tags' });
	const item = (label: string, ...value: Child[]) => {
		tags.append(p.el('dt', {}, label), p.el('dd', {}, ...value));
	};
	for (const t of tagTypes) {
		const names = work.tags.filter((tag) => tag.type === t.type).map((tag) => tag.name);
		if (names.length > 0) {
			item(`${names.length === 1 ? t.one : t.many}:`, names.join(', '));
		}
	}
	if (work.language !== undefined) {
		item('Language:', work.language);
	}
	const series = work.series.filter((s) => s.position !== undefined);
	if (series.length > 0) {
		item('Series:', series.map((s) => `Part ${String(s.position)} of ${s.title}`).join(', '));
	}
	if (work.collections.length > 0) {
		item('Collections:', work.collections.map((c) => c.title).join(', '));
	}
	const stats: string[] = [];
	if (work.published_on !== undefined) {
		stats.push(`Published: ${work.published_on}`);
	}
	const revised = revisedLabel(work);
	if (revised !== undefined && work.revised_on !== undefined) {
		stats.push(`${revised}: ${work.revised_on}`);
	}
	stats.push(
		`Words: ${count.format(work.words)}`,
		`Chapters: ${chapterCount(work.chapters_posted, work.chapters_expected)}`
	);
	item('Stats:', stats.join(' '));

	const hasEndNotes = work.end_notes_html !== undefined;
	p.add(
		p.el(
			'div',
			{ id: 'preface' },
			p.el('h2', { class: 'toc-heading' }, 'Preface'),
			p.el(
				'p',
				{ class: 'message' },
				p.el('b', {}, work.title),
				p.el('br'),
				'Posted originally on the ',
				p.el('a', { href: archiveUrl }, archiveName),
				' at ',
				p.el('a', { href: url }, url),
				'.'
			),
			p.el(
				'div',
				{ class: 'meta' },
				tags,
				p.el('h1', {}, work.title),
				p.el('div', { class: 'byline' }, `by ${byline(work)}`),
				...(work.summary_html === undefined ? [] : p.labelled('Summary', work.summary_html)),
				...(work.notes_html === undefined && !hasEndNotes
					? []
					: [
							p.el('p', {}, 'Notes'),
							work.notes_html !== undefined && p.userstuff('blockquote', work.notes_html),
							hasEndNotes && p.endNoteLink('work', `${afterwordName(prefix)}#endnotes`, work.notes_html !== undefined)
						])
			)
		)
	);
	return { name: `${prefix}preface.xhtml`, title: 'Preface', content: p.file() };
}

/**
 * AO3's show.html.erb for one chapter, in `div#chapters.userstuff`: a chaptered work's
 * _download_chapter (heading, summary, notes, text, end notes), or a one-shot's hidden title
 * heading and text.
 */
function chapterPage({ prefix, work }: WorkPages, c: Chapter, chaptered: boolean, sanitize: Sanitize): BookPage {
	const title = chaptered ? chapterHeading(c) : work.title;
	const p = new Page(title, sanitize);
	const endNotesId = `endnotes${String(c.position)}`;
	// AO3 shows a one-shot's text alone; its chapter's end notes are kept here all the same.
	const endNotes =
		c.end_notes_html !== undefined &&
		p.el('div', { class: 'meta', id: endNotesId }, ...p.labelled('Chapter End Notes', c.end_notes_html));
	const chapters = p.el('div', { id: 'chapters', class: 'userstuff' });
	if (!chaptered) {
		chapters.append(
			...present([p.el('h2', { class: 'toc-heading' }, title), p.userstuff('div', c.body_html), endNotes])
		);
	} else {
		chapters.append(
			...present([
				p.el(
					'div',
					{ class: 'meta group' },
					p.el('h2', { class: 'heading' }, title),
					...(c.summary_html === undefined ? [] : p.labelled('Chapter Summary', c.summary_html)),
					...(c.notes_html === undefined && c.end_notes_html === undefined
						? []
						: [
								p.el('p', {}, 'Chapter Notes'),
								c.notes_html !== undefined && p.userstuff('blockquote', c.notes_html),
								c.end_notes_html !== undefined && p.endNoteLink('chapter', `#${endNotesId}`, c.notes_html !== undefined)
							])
				),
				p.userstuff('div', c.body_html),
				endNotes
			])
		);
	}
	p.add(chapters);
	return { name: `${prefix}chapter-${String(c.position)}.xhtml`, title, content: p.file() };
}

/** AO3's _download_afterword: the work's end notes, and the invitation to comment on AO3. */
function afterwordPage({ prefix, work }: WorkPages, sanitize: Sanitize): BookPage {
	const p = new Page('Afterword', sanitize);
	p.add(
		p.el(
			'div',
			{ id: 'afterword' },
			p.el('h2', { class: 'toc-heading' }, 'Afterword'),
			work.end_notes_html !== undefined &&
				p.el(
					'div',
					{ class: 'meta' },
					p.el('div', { id: 'endnotes' }, ...p.labelled('End Notes', work.end_notes_html))
				),
			p.el(
				'p',
				{ class: 'message' },
				'Please ',
				p.el('a', { href: `${ao3WorkUrl(work.id)}/comments/new` }, 'drop by the Archive and comment'),
				' to let the creator know if you enjoyed their work!'
			)
		)
	);
	return { name: afterwordName(prefix), title: 'Afterword', content: p.file() };
}

/**
 * A work's pages, as AO3's download splits it: the preface, each chapter and the afterword. AO3
 * shows chapter headings for a chaptered work or more than one chapter (show.html.erb).
 */
function workPages(w: WorkPages, sanitize: Sanitize): BookPage[] {
	const chaptered = isChaptered(w.work.chapters_posted, w.work.chapters_expected) || w.chapters.length > 1;
	return [
		prefacePage(w, sanitize),
		...w.chapters.map((c) => chapterPage(w, c, chaptered, sanitize)),
		afterwordPage(w, sanitize)
	];
}

/** The EPUB 3 table of contents, in reading order, nested as `toc` is. */
function navPage(toc: readonly TocEntry[]): string {
	// The contents have no work HTML to sanitize.
	const p = new Page('Contents', () => document.createDocumentFragment());
	const list = (entries: readonly TocEntry[]): Element =>
		p.el(
			'ol',
			{},
			...entries.map((e) =>
				p.el('li', {}, p.el('a', { href: e.href }, e.title), e.children.length > 0 && list(e.children))
			)
		);
	const nav = p.el('nav', { id: 'toc' }, p.el('h1', {}, 'Contents'));
	nav.setAttributeNS(ns.epub, 'epub:type', 'toc');
	nav.append(list(toc));
	p.add(nav);
	return p.file();
}

/** How many levels `toc` nests. */
function tocDepth(toc: readonly TocEntry[]): number {
	return toc.reduce((depth, e) => Math.max(depth, 1 + tocDepth(e.children)), 0);
}

/**
 * The EPUB 2 table of contents (toc.ncx), which Calibre writes too: older and simpler e-readers
 * jump between chapters with it rather than nav.xhtml.
 */
function ncxFile(meta: BookMeta, toc: readonly TocEntry[]): string {
	const doc = document.implementation.createDocument(ns.ncx, 'ncx', null);
	const el = (tag: string, attrs: Record<string, string> = {}, ...children: (Node | string)[]): Element => {
		const e = doc.createElementNS(ns.ncx, tag);
		for (const [name, value] of Object.entries(attrs)) {
			e.setAttribute(name, value);
		}
		e.append(...children);
		return e;
	};
	const text = (s: string) => el('text', {}, s);
	// Numbered in reading order, an entry before those nested under it.
	let order = 0;
	const navPoints = (entries: readonly TocEntry[]): Element[] =>
		entries.map((e) => {
			order++;
			return el(
				'navPoint',
				{ id: `nav-${String(order)}`, playOrder: String(order) },
				el('navLabel', {}, text(e.title)),
				el('content', { src: e.href }),
				...navPoints(e.children)
			);
		});
	const root = doc.documentElement;
	root.setAttribute('version', '2005-1');
	root.append(
		el(
			'head',
			{},
			el('meta', { name: 'dtb:uid', content: meta.identifier }),
			el('meta', { name: 'dtb:depth', content: String(tocDepth(toc)) }),
			el('meta', { name: 'dtb:totalPageCount', content: '0' }),
			el('meta', { name: 'dtb:maxPageNumber', content: '0' })
		),
		el('docTitle', {}, text(meta.title)),
		el('navMap', {}, ...navPoints(toc))
	);
	return xmlFile(doc);
}

/** What the package document says about the book. */
interface BookMeta {
	/** The AO3 address: the identifier and the source. */
	identifier: string;
	title: string;
	/** The creators as one name. */
	creator: string;
	/** After "Fanworks". */
	subjects: readonly string[];
	date: string | undefined;
	/** Plain text; left out when empty. */
	description: string;
	series: { title: string; position: number } | undefined;
	made: Date;
}

/**
 * The package document: the book's metadata (what AO3 hands ebook-convert: the creators as one
 * name, "Fanworks" and the tags, the revised date, the publisher, the first series), its files,
 * and their reading order.
 */
function packageDocument(
	meta: BookMeta,
	pages: readonly BookPage[],
	images: ReadonlyMap<string, BookImage>,
	/** The images the pages use, by SHA-256, in the order first used. */
	used: ReadonlySet<string>
): string {
	const doc = document.implementation.createDocument(ns.opf, 'package', null);
	const pkg = doc.documentElement;
	pkg.setAttribute('version', '3.0');
	pkg.setAttribute('unique-identifier', 'book-id');
	pkg.setAttributeNS(ns.xmlns, 'xmlns:dc', ns.dc);
	const el = (tag: string, attrs: Record<string, string> = {}, text?: string): Element => {
		const e = tag.startsWith('dc:') ? doc.createElementNS(ns.dc, tag) : doc.createElementNS(ns.opf, tag);
		for (const [name, value] of Object.entries(attrs)) {
			e.setAttribute(name, value);
		}
		if (text !== undefined) {
			e.textContent = text;
		}
		return e;
	};

	const metadata = el('metadata');
	metadata.append(
		el('dc:identifier', { id: 'book-id' }, meta.identifier),
		el('dc:title', {}, meta.title),
		el('dc:language', {}, language),
		el('dc:creator', {}, meta.creator),
		el('dc:publisher', {}, archiveName),
		el('dc:subject', {}, 'Fanworks'),
		...meta.subjects.map((s) => el('dc:subject', {}, s)),
		el('dc:source', {}, meta.identifier),
		el('meta', { property: 'dcterms:modified' }, meta.made.toISOString().replace(/\.\d+Z$/, 'Z'))
	);
	if (meta.description !== '') {
		metadata.append(el('dc:description', {}, meta.description));
	}
	if (meta.date !== undefined) {
		metadata.append(el('dc:date', {}, meta.date));
	}
	// As ebook-convert's --series: Calibre's own meta, and EPUB 3's collection.
	if (meta.series !== undefined) {
		const { title } = meta.series;
		const position = String(meta.series.position);
		metadata.append(
			el('meta', { name: 'calibre:series', content: title }),
			el('meta', { name: 'calibre:series_index', content: position }),
			el('meta', { property: 'belongs-to-collection', id: 'series' }, title),
			el('meta', { refines: '#series', property: 'collection-type' }, 'series'),
			el('meta', { refines: '#series', property: 'group-position' }, position)
		);
	}

	const manifest = el('manifest');
	manifest.append(
		el('item', { id: 'nav', href: 'nav.xhtml', 'media-type': 'application/xhtml+xml', properties: 'nav' }),
		el('item', { id: 'ncx', href: 'toc.ncx', 'media-type': 'application/x-dtbncx+xml' }),
		el('item', { id: 'style', href: 'style.css', 'media-type': 'text/css' }),
		...pages.map((pg, i) =>
			el('item', { id: `page-${String(i + 1)}`, href: pg.name, 'media-type': 'application/xhtml+xml' })
		),
		...[...used].map((sha) => {
			const img = images.get(sha);
			if (img === undefined) {
				throw new Error('an image the pages use is not in the book');
			}
			return el('item', { id: `image-${sha}`, href: imagePath(sha, img), 'media-type': img.raster.mediaType });
		})
	);

	const spine = el('spine', { toc: 'ncx' });
	spine.append(...pages.map((_, i) => el('itemref', { idref: `page-${String(i + 1)}` })));

	pkg.append(metadata, manifest, spine);
	return xmlFile(doc);
}

/** Where an image is in the book, relative to the pages. */
function imagePath(sha: string, img: BookImage): string {
	return `images/${sha}.${img.raster.ext}`;
}

/** HTML as plain text, for the e-reader's library (`dc:description`). */
function plainText(html: string | undefined, sanitize: Sanitize): string {
	return html === undefined ? '' : sanitize(html).textContent.replace(/\s+/g, ' ').trim();
}

/** The book's images, and the ones its pages use, which are the only ones that go in. */
class ImageUse {
	readonly used = new Set<string>();

	constructor(readonly images: ReadonlyMap<string, BookImage>) {}

	/** The sanitizer for a work's HTML, with the work's images pointing into the book. */
	sanitizer(workImages: readonly WorkImage[]): Sanitize {
		const urls = imageMap(workImages);
		return (dirty) =>
			sanitizeFragment(dirty, urls, (sha) => {
				const img = this.images.get(sha);
				if (img === undefined) {
					return undefined;
				}
				this.used.add(sha);
				return imagePath(sha, img);
			});
	}
}

/** The book's files, by path in the zip, in the order they go in. */
function bookFiles(
	meta: BookMeta,
	pages: readonly BookPage[],
	toc: readonly TocEntry[],
	images: ImageUse
): Map<string, string | Uint8Array> {
	const files = new Map<string, string | Uint8Array>([
		// First and stored, as OCF requires, so a reader can tell the file's type from its start.
		['mimetype', 'application/epub+zip'],
		['META-INF/container.xml', containerXml],
		['OEBPS/content.opf', packageDocument(meta, pages, images.images, images.used)],
		['OEBPS/nav.xhtml', navPage(toc)],
		['OEBPS/toc.ncx', ncxFile(meta, toc)],
		['OEBPS/style.css', stylesheet]
	]);
	for (const pg of pages) {
		files.set(`OEBPS/${pg.name}`, pg.content);
	}
	for (const sha of images.used) {
		const img = images.images.get(sha);
		if (img !== undefined) {
			files.set(`OEBPS/${imagePath(sha, img)}`, img.bytes);
		}
	}
	return files;
}

/** AO3's Download#authors: the pseuds' bylines, sorted, as one name. */
function authors(creators: readonly WorkCreator[], anonymous: boolean): string {
	return anonymous
		? 'Anonymous'
		: creators
				.map(creatorName)
				.toSorted((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()))
				.join(', ') || 'Anonymous';
}

/** The work's EPUB's files, by path in the zip, in the order they go in. */
export function epubFiles(book: Book): Map<string, string | Uint8Array> {
	const { work } = book;
	const images = new ImageUse(book.images);
	const sanitize = images.sanitizer(work.images);
	const pages = workPages({ prefix: '', work, chapters: book.chapters }, sanitize);
	// The first series with a part number, as AO3 passes ebook-convert.
	const series = work.series.find((s) => s.position !== undefined);
	const meta: BookMeta = {
		identifier: ao3WorkUrl(work.id),
		title: work.title,
		creator: authors(work.creators, work.anonymous),
		subjects: work.tags.map((t) => t.name),
		date: work.revised_on ?? work.published_on,
		description: plainText(work.summary_html, sanitize),
		series: series?.position === undefined ? undefined : { title: series.title, position: series.position },
		made: book.made
	};
	return bookFiles(meta, pages, flatToc(pages), images);
}

/** The files as the bytes of an EPUB's zip. */
function zipBook(files: Map<string, string | Uint8Array>, made: Date): Uint8Array<ArrayBuffer> {
	const zip: Zippable = {};
	for (const [path, data] of files) {
		const bytes = typeof data === 'string' ? strToU8(data) : data;
		// The mimetype and the images (already compressed) are stored; the text is deflated.
		zip[path] = [bytes, { level: typeof data === 'string' && path !== 'mimetype' ? 6 : 0 }];
	}
	return zipSync(zip, { mtime: made });
}

/** The work's EPUB, as the bytes of its zip. */
export function buildEpub(book: Book): Uint8Array<ArrayBuffer> {
	return zipBook(epubFiles(book), book.made);
}

/** A part of a series' book, in reading order. */
export type SeriesPart =
	/** A work with its text: its chapters, in order. */
	| { kind: 'work'; position: number | undefined; work: Work; chapters: readonly Chapter[] }
	/**
	 * A part the book lacks: a part number no fetched work has, a work known only from a listing
	 * blurb, or (`fetched`) a fetched work without text. `work` is that work, when known.
	 */
	| {
			kind: 'missing';
			position: number | undefined;
			work: { id: number; title: string } | undefined;
			fetched: boolean;
	  };

/** What goes into a series' EPUB. */
export interface SeriesBook {
	series: Series;
	parts: readonly SeriesPart[];
	/** The images to carry, by SHA-256, for every work. */
	images: ReadonlyMap<string, BookImage>;
	made: Date;
}

/** A part as the series preface and the contents name it: "Part 2: <title>", or the title. */
function partName(position: number | undefined, title: string | undefined): string {
	const part = position === undefined ? undefined : `Part ${String(position)}`;
	return [part, title].filter((s) => s !== undefined).join(': ');
}

/** Why a part is missing, after its name. */
function missingNote(m: Extract<SeriesPart, { kind: 'missing' }>): string {
	return m.fetched ? "its text isn't in the mirror" : 'not in the mirror';
}

/** A series part's pages in the book: its first page, and the contents entry for them all. */
interface PlacedPart {
	part: SeriesPart;
	href: string;
	pages: BookPage[];
	toc: TocEntry;
}

/** The page standing in for a part the book lacks, where that part would be. */
function missingPage(
	series: Series,
	m: Extract<SeriesPart, { kind: 'missing' }>,
	name: string,
	title: string
): BookPage {
	const p = new Page(title, () => document.createDocumentFragment());
	const url = m.work === undefined ? ao3SeriesUrl(series.id) : ao3WorkUrl(m.work.id);
	p.add(
		p.el(
			'div',
			{ class: 'meta' },
			p.el('h2', {}, title),
			p.el(
				'p',
				{ class: 'message' },
				m.fetched ? "This work's text isn't in your mirror." : "This part isn't in your mirror."
			),
			p.el(
				'p',
				{ class: 'message' },
				m.work === undefined ? 'Find it in the series on the ' : 'Read it on the ',
				p.el('a', { href: archiveUrl }, archiveName),
				' at ',
				p.el('a', { href: url }, url),
				'.'
			)
		)
	);
	return { name, title, content: p.file() };
}

/** Each part's pages, under unique file names: `wN-` for a work, `part-N.xhtml` for a gap. */
function placeParts(book: SeriesBook, images: ImageUse): PlacedPart[] {
	const names = new Set<string>();
	return book.parts.map((part, i) => {
		const name = partName(part.position, part.work?.title);
		if (part.kind === 'work') {
			const prefix = `w${String(part.work.id)}-`;
			const pages = workPages({ prefix, work: part.work, chapters: part.chapters }, images.sanitizer(part.work.images));
			const href = pages[0]?.name ?? '';
			return { part, href, pages, toc: { title: name, href, children: flatToc(pages) } };
		}
		let file = part.position === undefined ? undefined : `part-${String(part.position)}.xhtml`;
		if (file === undefined || names.has(file)) {
			// No part number, or one shared with another gap: by the work, else by its place.
			file = part.work === undefined ? `part-x${String(i + 1)}.xhtml` : `w${String(part.work.id)}-missing.xhtml`;
		}
		names.add(file);
		const title = name === '' ? 'A part' : name;
		const pg = missingPage(book.series, part, file, title);
		return {
			part,
			href: file,
			pages: [pg],
			toc: { title: `${title} (${missingNote(part)})`, href: file, children: [] }
		};
	});
}

/**
 * The series' preface, after AO3's series page: where it was posted, its title, creators, dates,
 * stats, description and notes, then its parts, each linking to its pages, the missing ones
 * marked.
 */
function seriesPreface(series: Series, parts: readonly PlacedPart[], sanitize: Sanitize): BookPage {
	const p = new Page(series.title, sanitize);
	const url = ao3SeriesUrl(series.id);
	const facts = p.el('dl', { class: 'tags' });
	const item = (label: string, value: string) => {
		facts.append(p.el('dt', {}, label), p.el('dd', {}, value));
	};
	if (series.begun_on !== undefined) {
		item('Series Begun:', series.begun_on);
	}
	if (series.updated_on !== undefined) {
		item('Series Updated:', series.updated_on);
	}
	const stats = [`Words: ${count.format(series.words)}`];
	if (series.works_total !== null) {
		stats.push(`Works: ${count.format(series.works_total)}`);
	}
	stats.push(`Complete: ${series.complete ? 'Yes' : 'No'}`);
	item('Stats:', stats.join(' '));

	const list = p.el('ul', { class: 'parts' });
	for (const { part, href } of parts) {
		const link = p.el('a', { href }, partName(part.position, part.work?.title) || 'A part');
		list.append(p.el('li', {}, link, part.kind === 'work' ? ` by ${byline(part.work)}` : ` (${missingNote(part)})`));
	}

	p.add(
		p.el(
			'div',
			{ id: 'preface' },
			p.el('h2', { class: 'toc-heading' }, 'Preface'),
			p.el(
				'p',
				{ class: 'message' },
				p.el('b', {}, series.title),
				p.el('br'),
				'Posted originally on the ',
				p.el('a', { href: archiveUrl }, archiveName),
				' at ',
				p.el('a', { href: url }, url),
				'.'
			),
			p.el(
				'div',
				{ class: 'meta' },
				p.el('h1', {}, series.title),
				p.el('div', { class: 'byline' }, `by ${authorsInOrder(series.creators)}`),
				facts,
				...(series.summary_html === undefined ? [] : p.labelled('Description', series.summary_html)),
				...(series.notes_html === undefined ? [] : p.labelled('Notes', series.notes_html)),
				p.el('h2', {}, 'Works'),
				list
			)
		)
	);
	return { name: 'preface.xhtml', title: 'Preface', content: p.file() };
}

/** The series' byline: its creators as stored, or Anonymous when none is. */
function authorsInOrder(creators: readonly WorkCreator[]): string {
	return creators.length === 0 ? 'Anonymous' : creators.map(creatorName).join(', ');
}

/** The series' EPUB's files, by path in the zip, in the order they go in. */
export function seriesEpubFiles(book: SeriesBook): Map<string, string | Uint8Array> {
	const { series } = book;
	const images = new ImageUse(book.images);
	// The series' own HTML has no images of its own in the mirror: any it has become the note.
	const sanitize = images.sanitizer([]);
	const parts = placeParts(book, images);
	const preface = seriesPreface(series, parts, sanitize);
	const pages = [preface, ...parts.flatMap((pp) => pp.pages)];
	const toc: TocEntry[] = [{ title: preface.title, href: preface.name, children: [] }, ...parts.map((pp) => pp.toc)];
	const works = book.parts.flatMap((pt) => (pt.kind === 'work' ? [pt.work] : []));
	const meta: BookMeta = {
		identifier: ao3SeriesUrl(series.id),
		title: series.title,
		creator: authors(series.creators, false),
		subjects: [...new Set(works.flatMap((w) => w.tags.map((t) => t.name)))],
		date: series.updated_on ?? series.begun_on,
		description: plainText(series.summary_html, sanitize),
		series: undefined,
		made: book.made
	};
	return bookFiles(meta, pages, toc, images);
}

/** The series' EPUB, as the bytes of its zip. */
export function buildSeriesEpub(book: SeriesBook): Uint8Array<ArrayBuffer> {
	return zipBook(seriesEpubFiles(book), book.made);
}
