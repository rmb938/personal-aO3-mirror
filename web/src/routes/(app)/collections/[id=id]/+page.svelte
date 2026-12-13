<!--
	A collection's page (docs/part4-ui.md stage 13d), after AO3's collection works page: the
	title, the name in its AO3 URL, then the mirrored works in it, a page at a time.
-->
<script lang="ts">
	import {
		type Collection,
		getCollection,
		listCollectionWorks,
		type ListCollectionWorksParams,
		queryCollectionWorks,
		type QueryCollectionWorksParams,
		type WorkQueryRequest
	} from '#lib/api/api.gen.ts';
	import { describeFailure, unreachable } from '#lib/auth/messages.ts';
	import MirrorLink from '#lib/ops/MirrorLink.svelte';
	import WorkList from '#lib/works/WorkList.svelte';

	import type { PageProps } from './$types';

	// The `id` matcher (src/params.ts) hands over the collection ID as a number.
	let { params }: PageProps = $props();

	/** Shown for a 404: the route matched an ID, but the mirror has no such collection. */
	const notMirrored = "This collection isn't in your mirror.";

	type State = { kind: 'loading' } | { kind: 'ready'; collection: Collection } | { kind: 'failed'; text: string };
	// The type argument, so TypeScript doesn't narrow `state` to its first value.
	let state = $state<State>({ kind: 'loading' });
	/** Counts loads, so only the latest one's answer is shown. */
	let latest = 0;

	const id = $derived(params.id);
	const collection = $derived(state.kind === 'ready' ? state.collection : undefined);
	// The works list's routes: new ones (another collection) make the list fetch again.
	const listWorks = $derived((p: ListCollectionWorksParams) => listCollectionWorks(id, p));
	const queryWorks = $derived((body: WorkQueryRequest, p: QueryCollectionWorksParams) =>
		queryCollectionWorks(id, body, p)
	);

	async function load(want: number): Promise<void> {
		const mine = ++latest;
		state = { kind: 'loading' };
		try {
			const res = await getCollection(want);
			if (mine !== latest) {
				return; // the user has gone on to another collection
			}
			if (res.status === 200) {
				state = { kind: 'ready', collection: res.data };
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
	<title>{collection === undefined ? 'Collection' : collection.title} · ao3mirror</title>
</svelte:head>

<div class="collection">
	{#if state.kind === 'loading'}
		<p class="muted" aria-live="polite">Loading…</p>
	{:else if state.kind === 'failed'}
		<p class="error" role="alert">{state.text}</p>
	{:else if collection !== undefined}
		<header>
			<h1>{collection.title}</h1>
			<p class="muted">Collection name: {collection.name}</p>
		</header>
		<p><MirrorLink url={collection.mirror_source_url} /></p>

		<section aria-labelledby="works">
			<h2 id="works">Works</h2>
			<WorkList list={listWorks} query={queryWorks}>
				{#snippet empty()}
					<p class="muted">No mirrored work is in this collection.</p>
				{/snippet}
			</WorkList>
		</section>
	{/if}
</div>

<style>
	.collection {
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

	.muted {
		color: var(--color-muted);
	}

	.error {
		color: var(--color-accent);
	}
</style>
