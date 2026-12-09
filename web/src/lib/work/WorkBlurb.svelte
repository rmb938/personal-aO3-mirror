<!--
	One work in a listing, like AO3's blurb: title (a link to the work page) and byline, the
	fandoms, the tags (AO3's blurb_tag_block: warnings in bold, relationships, characters,
	additional tags; each links to its tag page), the summary and a line of stats. A blurb has no images (the listing doesn't send the
	work's image list), so its summary's images are left out.
-->
<script lang="ts">
	import { resolve } from '$app/paths';

	import type { WorkBlurb } from '#lib/api/api.gen.ts';
	import { formatTime } from '#lib/format.ts';
	import { continueHref, describePlace } from '#lib/place/links.ts';
	import { forgetPlace, saved } from '#lib/place/state.svelte.ts';

	import Byline from './Byline.svelte';
	import { isChaptered } from './chapters.ts';
	import { blurbTags, chapterCount } from './meta.ts';
	import WorkHtml from './WorkHtml.svelte';

	// savedTime adds when the place was saved to its line (the reading list, stage 9c-b).
	let { work, savedTime = false }: { work: WorkBlurb; savedTime?: boolean } = $props();

	const at = $derived(saved.places.get(work.id));
	/** The saved place as a person reads it, with when it was saved if asked for. */
	const where = $derived.by(() => {
		if (at === undefined) {
			return '';
		}
		const place = describePlace(at, isChaptered(work.chapters_posted, work.chapters_expected));
		return savedTime ? `${place}, saved ${formatTime(at.savedAt)}` : place;
	});
	const fandoms = $derived(work.tags.filter((t) => t.type === 'Fandom'));
	const tags = $derived(blurbTags(work.tags));
	const count = new Intl.NumberFormat();
</script>

<article class="blurb" aria-labelledby="blurb-{work.id}">
	<h2 id="blurb-{work.id}">
		<a href={resolve('/(app)/works/[id=id]', { id: work.id })}>{work.title}</a>
	</h2>
	<p class="byline">by <Byline creators={work.creators} anonymous={work.anonymous} /></p>
	{#if at !== undefined}
		<p class="place">
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- continueHref resolves -->
			<a href={continueHref(work.id, at)}>Continue reading</a>
			<span class="where">({where})</span>
			<button
				type="button"
				onclick={() => {
					forgetPlace(work.id);
				}}
			>
				Forget
			</button>
		</p>
	{/if}
	{#if fandoms.length > 0}
		<ul class="fandoms" aria-label="Fandoms">
			{#each fandoms as t (t.id)}
				<li><a class="tag-link" href={resolve('/(app)/tags/[id=id]', { id: t.id })}>{t.name}</a></li>
			{/each}
		</ul>
	{/if}
	{#if tags.length > 0}
		<ul class="tags" aria-label="Tags">
			{#each tags as t (t.id)}
				<li class:warning={t.type === 'ArchiveWarning'} class:relationship={t.type === 'Relationship'}>
					<a class="tag-link" href={resolve('/(app)/tags/[id=id]', { id: t.id })}>{t.name}</a>
				</li>
			{/each}
		</ul>
	{/if}
	{#if work.summary_html !== undefined}
		<WorkHtml html={work.summary_html} />
	{/if}
	<p class="stats">
		{#if work.language !== undefined}<span>{work.language}</span>{/if}
		<span>Words: {count.format(work.words)}</span>
		<span>Chapters: {chapterCount(work.chapters_posted, work.chapters_expected)}</span>
		{#if work.revised_on !== undefined}<span>Updated: {work.revised_on}</span>{/if}
	</p>
</article>

<style>
	.blurb {
		padding: var(--space-2) 0 var(--space-3);
		border-bottom: 1px solid var(--color-muted);
	}

	h2 {
		margin: 0;
		font-size: 1.125rem;
	}

	.byline {
		margin: 0;
	}

	.place {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1) var(--space-2);
		align-items: baseline;
		margin: var(--space-1) 0 0;
	}

	.where {
		color: var(--color-muted);
	}

	.place button {
		font-size: 0.875rem;
	}

	.fandoms {
		margin: var(--space-1) 0 0;
		padding: 0;
		list-style: none;
		color: var(--color-muted);
	}

	/* Fandoms and tags each run on as one comma-separated line, like AO3's. */
	.fandoms li,
	.tags li {
		display: inline;
	}

	.fandoms li:not(:last-child)::after,
	.tags li:not(:last-child)::after {
		content: ', ';
		font-weight: normal;
	}

	.tags {
		margin: var(--space-1) 0 0;
		padding: 0;
		list-style: none;
	}

	/* AO3 shows warnings in bold. */
	.tags .warning {
		font-weight: bold;
	}

	/* AO3 sets relationships apart with a grey background (li.relationships a), until the
	   tag link's hover or focus colour takes its place (app.css). */
	.tags .relationship a:not(:hover, :focus-visible) {
		background: var(--color-highlight);
	}

	.stats {
		display: flex;
		flex-wrap: wrap;
		gap: 0 var(--space-3);
		margin: 0;
		color: var(--color-muted);
		font-size: 0.875rem;
	}
</style>
