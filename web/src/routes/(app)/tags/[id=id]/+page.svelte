<!--
	A tag's page (docs/part4-ui.md stage 13c), after AO3's tag page and its works listing: the
	name, what kind of tag it is, what it is a synonym of, its related tags as linked groups,
	then the mirrored works a filter on it matches (its synonyms' and sub tags' too), a page at a
	time.
-->
<script lang="ts">
	import { resolve } from '$app/paths';

	import {
		getTag,
		listTagWorks,
		type ListTagWorksParams,
		queryTagWorks,
		type QueryTagWorksParams,
		type Tag,
		type WorkQueryRequest
	} from '#lib/api/api.gen.ts';
	import { describeFailure, unreachable } from '#lib/auth/messages.ts';
	import MirrorLink from '#lib/ops/MirrorLink.svelte';
	import { tagKind, tagRelations } from '#lib/tags/relations.ts';
	import WorkList from '#lib/works/WorkList.svelte';

	import type { PageProps } from './$types';

	// The `id` matcher (src/params.ts) hands over the tag ID as a number.
	let { params }: PageProps = $props();

	/** Shown for a 404: the route matched an ID, but the mirror has no such tag. */
	const notMirrored = "This tag isn't in your mirror.";

	type State = { kind: 'loading' } | { kind: 'ready'; tag: Tag } | { kind: 'failed'; text: string };
	// The type argument, so TypeScript doesn't narrow `state` to its first value.
	let state = $state<State>({ kind: 'loading' });
	/** Counts loads, so only the latest one's answer is shown. */
	let latest = 0;

	const id = $derived(params.id);
	const tag = $derived(state.kind === 'ready' ? state.tag : undefined);
	const relations = $derived(tag === undefined ? [] : tagRelations(tag));
	// The works list's routes: new ones (another tag) make the list fetch again.
	const listWorks = $derived((p: ListTagWorksParams) => listTagWorks(id, p));
	const queryWorks = $derived((body: WorkQueryRequest, p: QueryTagWorksParams) => queryTagWorks(id, body, p));

	async function load(want: number): Promise<void> {
		const mine = ++latest;
		state = { kind: 'loading' };
		try {
			const res = await getTag(want);
			if (mine !== latest) {
				return; // the user has gone on to another tag
			}
			if (res.status === 200) {
				state = { kind: 'ready', tag: res.data };
			} else if (res.status === 404) {
				state = { kind: 'failed', text: notMirrored };
			} else if (res.status !== 401) {
				// A 401 fired onSessionLost: the layout is on its way to the login page.
				state = { kind: 'failed', text: describeFailure(res, '').text };
			}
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
	<title>{tag === undefined ? 'Tag' : tag.name} · ao3mirror</title>
</svelte:head>

{#snippet tagLink(t: { id: number; name: string })}
	<a class="tag-link" href={resolve('/(app)/tags/[id=id]', { id: t.id })}>{t.name}</a>
{/snippet}

<div class="tag">
	{#if state.kind === 'loading'}
		<p class="muted" aria-live="polite">Loading…</p>
	{:else if state.kind === 'failed'}
		<p class="error" role="alert">{state.text}</p>
	{:else if tag !== undefined}
		<header>
			<h1>{tag.name}</h1>
			<p>{tagKind(tag)}</p>
			<!-- On every mirrored work, where other tags and filters can join it. -->
			<p><a href="{resolve('/(app)')}?tag={tag.id}">Filter works with this tag</a></p>
		</header>
		<p><MirrorLink url={tag.mirror_source_url} /></p>

		{#if tag.info_fetched_at === undefined}
			<p class="banner" role="note">This tag's AO3 page hasn't been mirrored yet, so its related tags aren't known.</p>
		{/if}
		{#if tag.merger !== null}
			<section aria-labelledby="merger">
				<h2 id="merger">Mergers</h2>
				<p>
					{tag.name} has been made a synonym of {@render tagLink(tag.merger)}. Works tagged with {tag.name} show up in {tag
						.merger.name}'s filter.
				</p>
			</section>
		{/if}
		{#each relations as r (r.heading)}
			<section class="relation" aria-label={r.heading}>
				<h2>{r.heading}:</h2>
				{#each r.groups as g, i (i)}
					{#if g.label !== undefined}<h3>{g.label}</h3>{/if}
					<ul class="tags" aria-label={g.label ?? r.heading}>
						{#each g.tags as t (t.id)}
							<li>{@render tagLink(t)}</li>
						{/each}
						{#if g.more > 0}
							<li class="more">and {g.more} more</li>
						{/if}
					</ul>
				{/each}
			</section>
		{/each}

		<section aria-labelledby="works">
			<h2 id="works">Works</h2>
			<WorkList list={listWorks} query={queryWorks}>
				{#snippet empty()}
					<p class="muted">No mirrored work has this tag.</p>
				{/snippet}
			</WorkList>
		</section>
	{/if}
</div>

<style>
	.tag {
		max-width: var(--list-page-width);
		margin: 0 auto;
	}

	h1 {
		margin-bottom: var(--space-1);
		font-family: var(--font-reading);
	}

	header p {
		margin-top: 0;
	}

	h2 {
		font-size: 1.125rem;
	}

	.relation h2 {
		margin-bottom: var(--space-1);
	}

	h3 {
		margin: var(--space-1) 0 0;
		color: var(--color-muted);
		font-size: 0.875rem;
	}

	/* Related tags run on as one comma-separated line, like AO3's. */
	.tags {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.tags li {
		display: inline;
	}

	.tags li:not(:last-child)::after {
		content: ', ';
	}

	.more {
		color: var(--color-muted);
	}

	/* As a work page's banners. */
	.banner {
		padding: var(--space-2) var(--space-3);
		border-inline-start: 4px solid var(--color-accent);
		background: color-mix(in srgb, var(--color-accent) 8%, transparent);
	}

	.muted {
		color: var(--color-muted);
	}

	.error {
		color: var(--color-accent);
	}
</style>
