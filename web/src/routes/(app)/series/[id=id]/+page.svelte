<!--
	A series' page (docs/part4-ui.md stage 13b), as AO3's series/show: the title and creators, the
	dates, description, notes and stats, how much of it is mirrored, its EPUB, then its parts in
	order, a line standing in for each part the mirror lacks. The parts load all at once (the
	EPUB and the gaps need the whole list) and show a page at a time.
-->
<script lang="ts">
	import { page } from '$app/state';

	import { getSeries, type Series } from '#lib/api/api.gen.ts';
	import { describeFailure, unreachable } from '#lib/auth/messages.ts';
	import { downloadSeriesEpub, type Progress } from '#lib/epub/download.ts';
	import EpubButton from '#lib/epub/EpubButton.svelte';
	import MirrorLink from '#lib/ops/MirrorLink.svelte';
	import { type Part, seriesParts, seriesStats } from '#lib/series/parts.ts';
	import { allSeriesWorks } from '#lib/series/works.ts';
	import Byline from '#lib/work/Byline.svelte';
	import { seriesGap } from '#lib/work/meta.ts';
	import WorkBlurb from '#lib/work/WorkBlurb.svelte';
	import WorkHtml from '#lib/work/WorkHtml.svelte';
	import Pager from '#lib/works/Pager.svelte';
	import { currentPage, pageCount } from '#lib/works/paging.ts';

	import type { PageProps } from './$types';

	// The `id` matcher (src/params.ts) hands over the series ID as a number.
	let { params }: PageProps = $props();

	/** Shown for a 404: the route matched an ID, but the mirror has no such series. */
	const notMirrored = "This series isn't in your mirror.";
	const perPage = 20;

	type State =
		{ kind: 'loading' } | { kind: 'ready'; series: Series; parts: Part[] } | { kind: 'failed'; text: string };
	// The type argument, so TypeScript doesn't narrow `state` to its first value.
	let state = $state<State>({ kind: 'loading' });
	/** Counts loads, so only the latest one's answer is shown. */
	let latest = 0;

	const id = $derived(params.id);
	const current = $derived(currentPage(page.url));
	const series = $derived(state.kind === 'ready' ? state.series : undefined);
	const parts = $derived(state.kind === 'ready' ? state.parts : []);
	const pages = $derived(pageCount(parts.length, perPage));
	const shown = $derived(parts.slice((current - 1) * perPage, current * perPage));
	const stats = $derived(series === undefined ? [] : seriesStats(series));
	const gap = $derived(series === undefined ? undefined : seriesGap(series));

	/** What went wrong with a request, or nothing for a 401 (the layout is on its way to login). */
	function failure(res: Parameters<typeof describeFailure>[0]): State | undefined {
		if (res.status === 404) {
			return { kind: 'failed', text: notMirrored };
		}
		return res.status === 401 ? undefined : { kind: 'failed', text: describeFailure(res, '').text };
	}

	async function load(want: number): Promise<void> {
		const mine = ++latest;
		state = { kind: 'loading' };
		try {
			const res = await getSeries(want);
			if (mine !== latest) {
				return; // the user has gone on to another series
			}
			if (res.status !== 200) {
				state = failure(res) ?? state;
				return;
			}
			const works = await allSeriesWorks(want);
			if (mine !== latest) {
				return;
			}
			state = works.ok
				? { kind: 'ready', series: res.data, parts: seriesParts(res.data, works.blurbs) }
				: (failure(works.res) ?? state);
		} catch {
			if (mine === latest) {
				state = { kind: 'failed', text: unreachable };
			}
		}
	}

	$effect(() => {
		void load(id);
	});
</script>

<svelte:head>
	<title>{series === undefined ? 'Series' : series.title} · ao3mirror</title>
</svelte:head>

<div class="series">
	{#if state.kind === 'loading'}
		<p class="muted" aria-live="polite">Loading…</p>
	{:else if state.kind === 'failed'}
		<p class="error" role="alert">{state.text}</p>
	{:else if series !== undefined}
		<header>
			<h1>{series.title}</h1>
			<p class="byline">by <Byline creators={series.creators} anonymous={false} /></p>
		</header>

		<p class="actions">
			{#if series.works_mirrored > 0}
				<EpubButton
					label="Download series EPUB"
					run={(progress: (p: Progress) => void) => downloadSeriesEpub(series.id, progress)}
				/>
			{/if}
			<MirrorLink url={series.mirror_source_url} />
		</p>

		<dl class="meta">
			{#if series.begun_on !== undefined}
				<dt>Series Begun:</dt>
				<dd>{series.begun_on}</dd>
			{/if}
			{#if series.updated_on !== undefined}
				<dt>Series Updated:</dt>
				<dd>{series.updated_on}</dd>
			{/if}
			{#if series.summary_html !== undefined}
				<dt>Description:</dt>
				<dd><WorkHtml as="blockquote" html={series.summary_html} /></dd>
			{/if}
			{#if series.notes_html !== undefined}
				<dt>Notes:</dt>
				<dd><WorkHtml as="blockquote" html={series.notes_html} /></dd>
			{/if}
			<dt>Stats:</dt>
			<dd>
				<!-- Each pair in a div, so a label never wraps away from its value. -->
				<dl class="stats">
					{#each stats as [label, value] (label)}
						<div>
							<dt>{label}:</dt>
							<dd>{value}</dd>
						</div>
					{/each}
				</dl>
			</dd>
		</dl>

		{#if gap !== undefined}
			<p class="banner" role="note">This series is only partly mirrored: {gap}</p>
		{/if}
		{#if series.last_fetched_at === undefined}
			<p class="banner" role="note">
				This series' AO3 page hasn't been mirrored yet, so only the works below are known to be in it.
			</p>
		{/if}

		<section aria-labelledby="parts">
			<h2 id="parts">Parts</h2>
			{#if parts.length === 0}
				<p class="muted">None of this series' works is in your mirror yet.</p>
			{/if}
			{#each shown as p (p.kind === 'work' ? `work-${String(p.work.id)}` : `gap-${String(p.position)}`)}
				{#if p.kind === 'work'}
					<div class="part">
						<p class="part-label">
							{#if p.position !== undefined}Part {p.position}{:else}Part number unknown{/if}{#if p.work.last_fetched_at === undefined}
								· text not mirrored yet{/if}
						</p>
						<WorkBlurb work={p.work} />
					</div>
				{:else}
					<p class="part gap">Part {p.position}: not in your mirror.</p>
				{/if}
			{/each}
			<Pager {current} {pages} />
		</section>
	{/if}
</div>

<style>
	.series {
		max-width: var(--reading-width);
		margin: 0 auto;
	}

	header {
		text-align: center;
	}

	h1 {
		margin-bottom: var(--space-1);
		font-family: var(--font-reading);
	}

	.byline {
		margin-top: 0;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		align-items: center;
		justify-content: center;
	}

	.meta {
		display: grid;
		grid-template-columns: max-content 1fr;
		gap: var(--space-1) var(--space-2);
		margin: 0;
		padding: var(--space-2) var(--space-3);
		border: 1px solid var(--color-muted);
	}

	/* On a phone the labels go above their values, as in a work's metadata box. */
	@media (width <= 30rem) {
		.meta {
			grid-template-columns: 1fr;
		}

		.meta > dd {
			margin-bottom: var(--space-1);
		}
	}

	.meta > dt {
		font-weight: bold;
	}

	dd {
		margin: 0;
	}

	/* The description and notes start level with their labels. */
	.meta :global(blockquote) {
		margin: 0;
	}

	.meta :global(blockquote > :first-child) {
		margin-top: 0;
	}

	.meta :global(blockquote > :last-child) {
		margin-bottom: 0;
	}

	.stats {
		display: flex;
		flex-wrap: wrap;
		gap: 0 var(--space-3);
		margin: 0;
	}

	.stats div {
		display: flex;
		gap: var(--space-1);
		white-space: nowrap;
	}

	.stats dt {
		color: var(--color-muted);
	}

	/* As a work page's banners. */
	.banner {
		padding: var(--space-2) var(--space-3);
		border-inline-start: 4px solid var(--color-accent);
		background: color-mix(in srgb, var(--color-accent) 8%, transparent);
	}

	.part-label {
		margin: var(--space-2) 0 0;
		color: var(--color-muted);
		font-size: 0.875rem;
	}

	.gap {
		margin: 0;
		padding: var(--space-2) 0 var(--space-3);
		border-bottom: 1px solid var(--color-muted);
		color: var(--color-muted);
		font-style: italic;
	}

	.muted {
		color: var(--color-muted);
	}

	.error {
		color: var(--color-accent);
	}
</style>
