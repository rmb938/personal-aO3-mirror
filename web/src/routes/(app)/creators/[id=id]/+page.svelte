<!--
	A creator's page (docs/part4-ui.md stage 13d), after AO3's pseud works page: the pseud, the
	AO3 user it belongs to when its name differs, then the mirrored works with it in the byline,
	a page at a time.
-->
<script lang="ts">
	import {
		type Creator,
		getCreator,
		listCreatorWorks,
		type ListCreatorWorksParams,
		queryCreatorWorks,
		type QueryCreatorWorksParams,
		type WorkQueryRequest
	} from '#lib/api/api.gen.ts';
	import { describeFailure, unreachable } from '#lib/auth/messages.ts';
	import MirrorLink from '#lib/ops/MirrorLink.svelte';
	import WorkList from '#lib/works/WorkList.svelte';

	import type { PageProps } from './$types';

	// The `id` matcher (src/params.ts) hands over the creator ID as a number.
	let { params }: PageProps = $props();

	/** Shown for a 404: the route matched an ID, but the mirror has no such creator. */
	const notMirrored = "This creator isn't in your mirror.";

	type State = { kind: 'loading' } | { kind: 'ready'; creator: Creator } | { kind: 'failed'; text: string };
	// The type argument, so TypeScript doesn't narrow `state` to its first value.
	let state = $state<State>({ kind: 'loading' });
	/** Counts loads, so only the latest one's answer is shown. */
	let latest = 0;

	const id = $derived(params.id);
	const creator = $derived(state.kind === 'ready' ? state.creator : undefined);
	// The works list's routes: new ones (another creator) make the list fetch again.
	const listWorks = $derived((p: ListCreatorWorksParams) => listCreatorWorks(id, p));
	const queryWorks = $derived((body: WorkQueryRequest, p: QueryCreatorWorksParams) => queryCreatorWorks(id, body, p));

	async function load(want: number): Promise<void> {
		const mine = ++latest;
		state = { kind: 'loading' };
		try {
			const res = await getCreator(want);
			if (mine !== latest) {
				return; // the user has gone on to another creator
			}
			if (res.status === 200) {
				state = { kind: 'ready', creator: res.data };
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
	<title>{creator === undefined ? 'Creator' : creator.pseud} · ao3mirror</title>
</svelte:head>

<div class="creator">
	{#if state.kind === 'loading'}
		<p class="muted" aria-live="polite">Loading…</p>
	{:else if state.kind === 'failed'}
		<p class="error" role="alert">{state.text}</p>
	{:else if creator !== undefined}
		<header>
			<h1>{creator.pseud}</h1>
			<!-- AO3 writes a pseud other than the login as "pseud (login)". -->
			{#if creator.user !== creator.pseud}
				<p>A pseud of {creator.user}.</p>
			{/if}
		</header>
		<p><MirrorLink url={creator.mirror_source_url} /></p>

		<section aria-labelledby="works">
			<h2 id="works">Works</h2>
			<WorkList list={listWorks} query={queryWorks}>
				{#snippet empty()}
					<p class="muted">No mirrored work is by this creator.</p>
				{/snippet}
			</WorkList>
		</section>
	{/if}
</div>

<style>
	.creator {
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
