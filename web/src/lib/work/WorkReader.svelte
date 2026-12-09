<!--
	A work's reading view (docs/part4-ui.md stage 8b), as otwarchive's works/show and
	chapters/show: the navigation, the metadata box, the banners, then in #workskin the preface
	(title, byline, and on the first chapter the summary and notes), the chapters, and after the
	last one the work's end notes. The work comes from the layout; this loads the chapter bodies.
-->
<script lang="ts">
	import { afterNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { tick, untrack } from 'svelte';

	import { type Chapter as ChapterData, getChapter, getWorkChapters } from '#lib/api/api.gen.ts';
	import { problemSlug } from '#lib/api/problem.ts';
	import { describeFailure, unreachable } from '#lib/auth/messages.ts';
	import { anchorAt, blockSpan, resolveAnchor } from '#lib/place/anchor.ts';
	import PlaceOffer from '#lib/place/PlaceOffer.svelte';
	import { type ChapterBox, placeAt, resumeParam, scrollDelta } from '#lib/place/places.ts';
	import { downloadEpub, type Progress } from '#lib/epub/download.ts';
	import EpubButton from '#lib/epub/EpubButton.svelte';
	import { savePlace, saved } from '#lib/place/state.svelte.ts';
	import { skinScopeClass } from '#lib/sanitize/skin.ts';

	import Byline from './Byline.svelte';
	import Chapter from './Chapter.svelte';
	import ChapterNav from './ChapterNav.svelte';
	import { chapterPlace, isChaptered, type ReadingView } from './chapters.ts';
	import { getWorkContext } from './context.ts';
	import { seriesGap, statusNote } from './meta.ts';
	import WorkHtml from './WorkHtml.svelte';
	import WorkMeta from './WorkMeta.svelte';

	let { view }: { view: ReadingView } = $props();

	const ctx = getWorkContext();
	const work = $derived(ctx.work);
	const images = $derived(ctx.images);

	const chaptered = $derived(isChaptered(work.chapters_posted, work.chapters_expected));
	const many = $derived(work.chapters.length > 1);
	const place = $derived(view.kind === 'chapter' ? chapterPlace(work.chapters, view.position) : undefined);
	// The preface's summary and notes go with the first chapter, the work's end notes with the
	// last; the entire work has both.
	const showPreface = $derived(view.kind === 'full' || place?.first === true);
	const showAfterword = $derived(view.kind === 'full' || place?.last === true);
	const lastPosition = $derived(work.chapters.at(-1)?.position);

	const gaps = $derived(
		work.series.flatMap((s) => {
			const gap = seriesGap(s);
			return gap === undefined ? [] : [{ id: s.id, title: s.title, gap }];
		})
	);
	const note = $derived(statusNote(work.status));
	/** Whether the work's text is mirrored, so there is something to put in an EPUB. */
	const mirrored = $derived(work.last_fetched_at !== undefined && work.chapters.length > 0);

	/** Where the work's end notes are: here, or on the last chapter's page. */
	const endNotesHref = $derived(
		showAfterword || lastPosition === undefined
			? '#work_endnotes'
			: `${resolve('/(app)/works/[id=id]/chapters/[position=position]', { id: work.id, position: lastPosition })}#work_endnotes`
	);

	type Text = { kind: 'loading' } | { kind: 'ready'; chapters: ChapterData[] } | { kind: 'failed'; text: string };
	let text: Text = $state({ kind: 'loading' });
	// Counts loads, so a slow answer for a chapter the user has moved on from is dropped.
	let loads = 0;

	async function fallBackToChapters(workId: number, first: number): Promise<void> {
		await goto(resolve('/(app)/works/[id=id]/chapters/[position=position]', { id: workId, position: first }), {
			replace: true,
			state: { workTooLarge: true }
		});
	}

	async function load(workId: number, v: ReadingView, hasChapters: boolean, first: number): Promise<void> {
		const mine = ++loads;
		text = { kind: 'loading' };
		if (!hasChapters) {
			text = { kind: 'ready', chapters: [] }; // a work known only from listings has none
			return;
		}
		try {
			if (v.kind === 'full') {
				const res = await getWorkChapters(workId);
				if (mine !== loads) {
					return;
				}
				if (res.status === 200) {
					text = { kind: 'ready', chapters: res.data.chapters };
				} else if (res.status === 422 && problemSlug(res.data) === 'work-too-large') {
					await fallBackToChapters(workId, first);
					return;
				} else if (res.status === 404) {
					text = { kind: 'failed', text: "This work isn't in your mirror any more." };
				} else if (res.status !== 401) {
					text = { kind: 'failed', text: describeFailure(res, '').text };
				}
			} else {
				const res = await getChapter(workId, v.position);
				if (mine !== loads) {
					return;
				}
				if (res.status === 200) {
					text = { kind: 'ready', chapters: [res.data] };
				} else if (res.status === 404) {
					text = { kind: 'failed', text: "This chapter isn't in your mirror." };
				} else if (res.status !== 401) {
					text = { kind: 'failed', text: describeFailure(res, '').text };
				}
			}
		} catch {
			if (mine === loads) {
				text = { kind: 'failed', text: unreachable };
			}
			return;
		}
		// The router scrolled to the URL's fragment before the text was in; now it is there. (A
		// Continue link's ?resume scrolls instead, below.)
		await tick();
		if (mine === loads && page.url.hash.length > 1 && !page.url.searchParams.has(resumeParam)) {
			document.getElementById(decodeURIComponent(page.url.hash.slice(1)))?.scrollIntoView();
		}
	}

	/** The element holding the chapter at `p`: its section, or a one-shot's #chapters. */
	function chapterElement(p: number): HTMLElement | null {
		return document.getElementById(chaptered ? `chapter-${String(p)}` : 'chapters');
	}

	/** A chapter element's text (Chapter.svelte's `div.userstuff`), without its heading or notes. */
	function chapterText(chapter: HTMLElement): Element | null {
		return chapter.querySelector(':scope > div.userstuff');
	}

	/** Waits for the images in #chapters (at most `ms`), so none moves the text once scrolled. */
	async function imagesSettled(ms: number): Promise<void> {
		const images = [...(document.getElementById('chapters')?.querySelectorAll('img') ?? [])];
		const loaded = Promise.allSettled(images.map((img) => (img.complete ? Promise.resolve() : img.decode())));
		await Promise.race([loaded, new Promise((done) => setTimeout(done, ms))]);
	}

	/**
	 * A Continue link (?resume): scrolls to the work's saved place if it is in this view, then
	 * takes the param out of the URL, so a reload stays where the reader has got to. `current`
	 * says whether the text it waited on is still the one shown.
	 */
	async function resume(workId: number, v: ReadingView, current: () => boolean): Promise<void> {
		const at = saved.places.get(workId);
		if (at?.view === v.kind && (v.kind === 'full' || at.position === v.position)) {
			await imagesSettled(3000);
			// After the router's own scroll (to the top) for the navigation that brought ?resume.
			await new Promise(requestAnimationFrame);
			const el = current() ? chapterElement(at.position) : null;
			if (el !== null) {
				// The anchored block, which the same text has at any width or size; else the
				// fraction of the whole chapter.
				const body = chapterText(el);
				const block = at.anchor === undefined || body === null ? undefined : resolveAnchor(body, at.anchor.path);
				window.scrollBy(
					0,
					block === undefined || at.anchor === undefined
						? scrollDelta(el.getBoundingClientRect(), at.fraction)
						: scrollDelta(blockSpan(block), at.anchor.fraction)
				);
			}
		}
		if (!current()) {
			return;
		}
		const url = new URL(page.url.href);
		url.searchParams.delete(resumeParam);
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- this page's own URL, less the param
		await goto(url, { replace: true, shallow: true, state: page.state });
	}

	// Each navigation to a ?resume URL asks once to scroll to the saved place, once the text is
	// in. Counted from afterNavigate, not read from page.url: a Continue link to the view already
	// shown loads nothing, and after resume's shallow replace page.url still has the param (a
	// shallow navigation updates only page.shallow), so a second Continue changes nothing there.
	// The URL it mounted at counts too: arriving from another page, the work layout loads the
	// work first, so this mounts after that navigation's afterNavigate has run. (Asked twice
	// before the text is in, it still resumes once.)
	let resumeAsked = $state(page.url.searchParams.has(resumeParam) ? 1 : 0);
	let resumeDone = 0;
	afterNavigate((nav) => {
		if (nav.to?.url.searchParams.has(resumeParam) === true) {
			resumeAsked++;
		}
	});
	$effect(() => {
		if (resumeAsked === resumeDone || text.kind !== 'ready') {
			return;
		}
		resumeDone = resumeAsked;
		const shown = text;
		const v: ReadingView = kind === 'full' ? { kind } : { kind, position };
		untrack(() => void resume(work.id, v, () => text === shown));
	});

	/** The loaded chapters' boxes, in order. */
	function chapterBoxes(chapters: readonly ChapterData[]): ChapterBox[] {
		return chapters.flatMap((c) => {
			const box = chapterElement(c.position)?.getBoundingClientRect();
			return box === undefined ? [] : [{ position: c.position, top: box.top, height: box.height }];
		});
	}

	let savedNote = $state(false);
	let savedNoteTimer: ReturnType<typeof setTimeout> | undefined;
	$effect(() => () => {
		clearTimeout(savedNoteTimer);
	});

	/**
	 * "Save my place": the chapter at the top of the screen, how far through it, and the block
	 * of its text there (anchor.ts), which stays put when the width or text size changes.
	 */
	function saveHere(): void {
		if (text.kind !== 'ready') {
			return;
		}
		const at = placeAt(chapterBoxes(text.chapters), 0);
		if (at === undefined) {
			return;
		}
		const chapter = chapterElement(at.position);
		const body = chapter === null ? null : chapterText(chapter);
		const anchor = body === null ? undefined : anchorAt(body, 0);
		savePlace(work.id, { view: view.kind, ...at, ...(anchor === undefined ? {} : { anchor }), savedAt: Date.now() });
		savedNote = true;
		clearTimeout(savedNoteTimer);
		savedNoteTimer = setTimeout(() => (savedNote = false), 2500);
	}

	/** The work's opening views (the entire work, its first chapter) offer its saved place. */
	const offerPlace = $derived(view.kind === 'full' || place?.first === true);

	// Primitives, so a new view object for the same chapter (a fragment link) loads nothing.
	const kind = $derived(view.kind);
	const position = $derived(view.kind === 'chapter' ? view.position : 0);

	$effect(() => {
		const v: ReadingView = kind === 'full' ? { kind } : { kind, position };
		void load(work.id, v, work.chapters.length > 0, work.chapters[0]?.position ?? 1);
	});
</script>

{#if offerPlace}
	<PlaceOffer workId={work.id} {chaptered} />
{/if}

{#if ctx.skin.kind === 'sheet' || mirrored}
	<!-- The work's actions, as in AO3's work navigation: its style toggle and the download. -->
	<p class="work-actions">
		{#if ctx.skin.kind === 'sheet'}
			<!-- AO3's "Hide Creator's Style"; here, for this work while it is open. -->
			<button type="button" onclick={() => (ctx.skinShown = !ctx.skinShown)}>
				{ctx.skinShown ? "Hide Creator's Style" : "Show Creator's Style"}
			</button>
		{/if}
		{#if mirrored}
			<EpubButton label="Download EPUB" run={(progress: (p: Progress) => void) => downloadEpub(work, progress)} />
		{/if}
	</p>
{/if}

{#if many}
	<ChapterNav workId={work.id} chapters={work.chapters} {view} {place} at="top" />
{/if}

<WorkMeta {work} />

{#each gaps as g (g.id)}
	<p class="banner" role="note">
		This work is in <a class="series-title" href={resolve('/(app)/series/[id=id]', { id: g.id })}>{g.title}</a>, which
		is only partly mirrored:
		{g.gap}
	</p>
{/each}
{#if note !== undefined}
	<p class="banner" role="note">{note}</p>
{/if}
{#if work.last_fetched_at === undefined}
	<p class="banner" role="note">This work is only known from a listing so far: its text hasn't been mirrored yet.</p>
{/if}
{#if view.kind === 'chapter' && page.state.workTooLarge === true}
	<p class="banner" role="note">This work is too large to show all at once, so it is shown one chapter at a time.</p>
{/if}
{#if ctx.skin.kind === 'failed'}
	<p class="banner" role="note">This work's style couldn't be loaded, so it is shown without it.</p>
{/if}

<!--
	The skin's rules are scoped to .ao3m-skin-scope (#lib/sanitize/skin.ts), so they can style
	#workskin and what is in it but not the frame, whose paint containment keeps anything the
	skin moves or positions from painting outside the work's text.
-->
<div class="skin-frame">
	<div class={skinScopeClass}>
		<div id="workskin">
			<div class="preface group">
				<header>
					<h1 class="title heading">{work.title}</h1>
					<p class="byline heading">by <Byline creators={work.creators} anonymous={work.anonymous} /></p>
				</header>

				{#if showPreface}
					{#if work.summary_html !== undefined}
						<section class="summary module" aria-labelledby="summary">
							<h2 id="summary">Summary</h2>
							<WorkHtml as="blockquote" html={work.summary_html} {images} />
						</section>
					{/if}
					{#if work.notes_html !== undefined || work.end_notes_html !== undefined}
						<section class="notes module" aria-labelledby="notes">
							<h2 id="notes">Notes</h2>
							{#if work.notes_html !== undefined}
								<WorkHtml as="blockquote" html={work.notes_html} {images} />
							{/if}
							{#if work.end_notes_html !== undefined}
								<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved above, or a fragment -->
								<p class="jump">
									(See the end of the work for
									<a href={endNotesHref}>{work.notes_html === undefined ? 'notes' : 'more notes'}</a>.)
								</p>
								<!-- eslint-enable svelte/no-navigation-without-resolve -->
							{/if}
						</section>
					{/if}
				{/if}
			</div>

			<div id="chapters">
				{#if text.kind === 'ready'}
					{#each text.chapters as c (c.position)}
						<Chapter chapter={c} workId={work.id} {chaptered} {images} />
					{/each}
				{:else if text.kind === 'loading'}
					<p class="ao3m-muted" aria-live="polite">Loading…</p>
				{:else}
					<p class="ao3m-error" role="alert">{text.text}</p>
				{/if}
			</div>

			{#if showAfterword && work.end_notes_html !== undefined}
				<div class="afterword preface group">
					<section class="end notes module" id="work_endnotes" aria-labelledby="work-endnotes-heading">
						<h2 id="work-endnotes-heading">End Notes</h2>
						<WorkHtml as="blockquote" html={work.end_notes_html} {images} />
					</section>
				</div>
			{/if}
		</div>
	</div>
</div>

{#if many}
	<ChapterNav workId={work.id} chapters={work.chapters} {view} {place} at="bottom" />
{/if}

{#if text.kind === 'ready' && text.chapters.length > 0}
	<!-- Saving is manual only, so skimming a work never moves its saved place. -->
	<div class="save-place">
		<span class="saved-note" role="status">{savedNote ? 'Place saved' : ''}</span>
		<button type="button" onclick={saveHere}>Save my place</button>
	</div>
{/if}

<style>
	/* Floating at the bottom-right, so it is at hand mid-chapter; outside the skin's frame. */
	.save-place {
		position: fixed;
		inset: auto var(--space-3) var(--space-3) auto;
		display: flex;
		gap: var(--space-2);
		align-items: center;
	}

	.save-place button {
		box-shadow: 0 var(--space-1) var(--space-2) rgb(0 0 0 / 25%);
	}

	.saved-note:not(:empty) {
		padding: var(--space-1) var(--space-2);
		border-radius: var(--space-1);
		color: var(--color-text);
		background: var(--color-highlight);
	}

	/* Paint containment also makes the frame the containing block of anything the skin
	   positions, and clips what it paints to the frame's box. */
	.skin-frame {
		contain: paint;

		/* The reader settings' text size; the skin's relative sizes scale with it. */
		font-size: var(--reading-size);
	}

	.work-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2) var(--space-3);
		align-items: center;
		justify-content: center;
		margin-block: var(--space-2) 0;
	}

	header {
		margin-top: var(--space-4);
		text-align: center;
	}

	h1 {
		margin-bottom: var(--space-1);
		font-family: var(--font-reading);
	}

	.byline {
		margin-top: 0;
	}

	/* The work's own preface groups, set like a chapter's (Chapter.svelte, after AO3's). */
	@media (width >= 40rem) {
		.preface {
			margin-inline: var(--space-4);
		}
	}

	/* AO3 has no rule above the afterword; this one marks the last chapter's end like the rest. */
	.afterword {
		margin-block: var(--space-4) var(--space-3);
		padding-top: var(--space-2);
		border-top: 1px solid var(--color-muted);
	}

	.preface section h2 {
		padding-bottom: var(--space-1);
		border-bottom: 1px solid var(--color-muted);
		font-size: 1.125rem;
	}

	.banner {
		padding: var(--space-2) var(--space-3);
		border-inline-start: 4px solid var(--color-accent);
		background: color-mix(in srgb, var(--color-accent) 8%, transparent);
	}

	.series-title {
		font-style: italic;
	}

	.jump {
		color: var(--color-muted);
		font-size: 0.875rem;
	}

	.ao3m-muted {
		color: var(--color-muted);
	}

	.ao3m-error {
		color: var(--color-accent);
	}
</style>
