<!--
	A search page's results (docs/part4-ui.md stage 14d: tags, creators): the count, the items and
	the pager, with loading and error states, for the search the URL holds. A link with unusable
	params is rewritten without them (`goto` with `replace`) and a note names them, as works lists
	do. Each new search or page fetches again; only the latest fetch's answer shows. The page
	brings the parsed search, its QUERY route and how an item reads.
-->
<script lang="ts" generics="Q, T extends { id: number }">
	import type { Snippet } from 'svelte';

	import { goto } from '$app/navigation';
	import { page } from '$app/state';

	import type { HTTPStatusCodes } from '#lib/api/api.gen.ts';
	import { unreachable } from '#lib/auth/messages.ts';
	import Pager from '#lib/works/Pager.svelte';
	import { currentPage, pageCount } from '#lib/works/paging.ts';

	import { searchFailure } from './failure.ts';
	import { droppedNotice, withoutParams } from './params.ts';

	/** One page of results, as every QUERY listing returns it. */
	interface Page {
		items: T[];
		page: number;
		total: number;
	}

	type Response =
		| { status: 200; data: Page; headers: Headers }
		| { status: Exclude<HTTPStatusCodes, 200>; data: unknown; headers: Headers };

	interface Props {
		/** The search the URL asks for (the page's parse of `page.url`). */
		query: Q;
		/** The URL's params the parse left out: the URL is rewritten without them. */
		dropped: readonly string[];
		/** Whether the search filters anything, which picks the empty text. */
		filtered: boolean;
		/** Fetches one page of the search: the QUERY route. */
		load: (query: Q, paging: { page: number; per_page: number }) => Promise<Response>;
		perPage: number;
		/** What the items are, singular and plural ("tag", "tags"). */
		noun: [string, string];
		/** How one item reads, in its list item. */
		item: Snippet<[T]>;
		/** Shown in place of the list when nothing is mirrored and nothing filters it. */
		empty: Snippet;
	}

	let { query, dropped, filtered, load, perPage, noun, item, empty }: Props = $props();

	let list: Page | undefined = $state();
	let error = $state('');
	/** Counts fetches, so only the latest one's answer is shown. */
	let latest = 0;
	/** The note that the URL held params that can't be used, and the URL it was rewritten to. */
	let dropNotice: { text: string; at: string } | undefined = $state();

	const current = $derived(currentPage(page.url));
	const pages = $derived(list === undefined ? 1 : pageCount(list.total, perPage));
	const here = $derived(page.url.pathname + page.url.search);

	async function fetchPage(q: Q, n: number): Promise<void> {
		const mine = ++latest;
		error = '';
		try {
			const res = await load(q, { page: n, per_page: perPage });
			if (mine !== latest) {
				return; // the user has gone on to another page or search
			}
			if (res.status === 200) {
				list = res.data;
			} else if (res.status !== 401) {
				// A 401 fired onSessionLost: the layout is on its way to the login page.
				error = searchFailure(res);
			}
		} catch {
			if (mine === latest) {
				error = unreachable;
			}
		}
	}

	$effect(() => {
		if (dropped.length > 0) {
			// Show the results for the URL without them, and say what was left out.
			const to = withoutParams(page.url, dropped);
			dropNotice = { text: droppedNotice(dropped), at: to };
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- the current URL's path, already resolved
			void goto(to, { replace: true, reset: false, state: page.state });
			return;
		}
		void fetchPage(query, current);
	});
</script>

<div class="results" aria-busy={list === undefined && error === ''}>
	{#if dropNotice?.at === here}
		<p class="notice" role="status">{dropNotice.text}</p>
	{/if}
	{#if error !== ''}
		<p class="error" role="alert">{error}</p>
	{:else if list === undefined}
		<p class="muted" aria-live="polite">Loading…</p>
	{:else if list.total === 0}
		{#if filtered}
			<p class="muted">Nothing in your mirror matches this search.</p>
		{:else}
			{@render empty()}
		{/if}
	{:else}
		<p class="muted">
			{list.total === 1 ? `1 ${noun[0]}` : `${String(list.total)} ${noun[1]}`}{#if pages > 1}, page {list.page} of {pages}{/if}
		</p>
		<ul class="items" aria-label="Results">
			{#each list.items as it (it.id)}
				<li>{@render item(it)}</li>
			{/each}
		</ul>
		<Pager {current} {pages} previous="Previous" next="Next" />
	{/if}
</div>

<style>
	.items {
		list-style: none;
		padding: 0;
	}

	.items li {
		margin-bottom: var(--space-1);
	}

	.muted {
		color: var(--color-muted);
	}

	.error {
		color: var(--color-accent);
	}

	.notice {
		padding: var(--space-2) var(--space-3);
		border-inline-start: 4px solid var(--color-accent);
		background: color-mix(in srgb, var(--color-accent) 8%, transparent);
	}
</style>
