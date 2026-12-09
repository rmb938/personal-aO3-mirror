<!--
	A list of works a page at a time (docs/part4-ui.md stages 13a and 14a): the total, the blurbs
	and the pager, with loading and error states, and the "Sort and filter" panel. The page, sort
	and filters come from the URL (#lib/search/works.ts), so each list (all works, a tag's, a
	creator's) brings only its routes: `list` (GET) for a plain or only sorted list, `query`
	(QUERY, under the search rate limit) once it filters or searches. A new `list` or `query`
	(another tag) fetches again.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';

	import { goto } from '$app/navigation';
	import { page } from '$app/state';

	import type { listWorksResponse, SortDirection, WorkList, WorkQueryRequest, WorkSort } from '#lib/api/api.gen.ts';
	import { problemSlug } from '#lib/api/problem.ts';
	import { describeFailure, plural, retryAfterSeconds, unreachable } from '#lib/auth/messages.ts';
	import { needsSearch, parseWorkQuery, withoutParams } from '#lib/search/works.ts';
	import WorkBlurb from '#lib/work/WorkBlurb.svelte';

	import Pager from './Pager.svelte';
	import { currentPage, pageCount } from './paging.ts';
	import WorkFilters from './WorkFilters.svelte';

	interface Paging {
		page: number;
		per_page: number;
	}

	interface Props {
		/** Fetches one page with at most a sort: the GET route. Any works list's response fits. */
		list: (params: Paging & { sort?: WorkSort; direction?: SortDirection }) => Promise<listWorksResponse>;
		/** Fetches one page with filters or search text: the QUERY route. */
		query: (body: WorkQueryRequest, params: Paging) => Promise<listWorksResponse>;
		/** Shown in place of the list when it has no works and nothing filters it. */
		empty: Snippet;
	}

	let { list: listRoute, query: queryRoute, empty }: Props = $props();

	const perPage = 20;

	let list: WorkList | undefined = $state();
	let error = $state('');
	/** Counts fetches, so only the latest one's answer is shown. */
	let latest = 0;
	/** The note that the URL held filters that can't be used, and the URL it was rewritten to. */
	let dropNotice: { text: string; at: string } | undefined = $state();

	const current = $derived(currentPage(page.url));
	const parsed = $derived(parseWorkQuery(page.url));
	const searched = $derived(needsSearch(parsed.query));
	const pages = $derived(list === undefined ? 1 : pageCount(list.total, perPage));
	const here = $derived(page.url.pathname + page.url.search);

	async function fetchPage(routes: Pick<Props, 'list' | 'query'>, query: WorkQueryRequest, n: number): Promise<void> {
		const mine = ++latest;
		error = '';
		const paging = { page: n, per_page: perPage };
		try {
			const res = needsSearch(query)
				? await routes.query(query, paging)
				: await routes.list({ ...paging, sort: query.sort, direction: query.direction });
			if (mine !== latest) {
				return; // the user has gone on to another page or list
			}
			if (res.status === 200) {
				list = res.data;
			} else if (problemSlug(res.data) === 'rate-limited') {
				const wait = retryAfterSeconds(res.headers);
				error =
					wait === undefined
						? 'Searching too fast. Try again in a moment.'
						: `Searching too fast. Try again in ${plural(wait, 'second')}.`;
			} else if (res.status !== 401) {
				// A 401 fired onSessionLost: the layout is on its way to the login page.
				error = describeFailure(res, '').text;
			}
		} catch {
			if (mine === latest) {
				error = unreachable;
			}
		}
	}

	$effect(() => {
		const { query, dropped } = parsed;
		if (dropped.length > 0) {
			// Show the list for the URL without them, and say what was left out.
			const to = withoutParams(page.url, dropped);
			const names = dropped.join(', ');
			dropNotice = { text: `Left out filters this link had that can't be used: ${names}.`, at: to };
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- the current URL's path, already resolved
			void goto(to, { replace: true, reset: false, state: page.state });
			return;
		}
		void fetchPage({ list: listRoute, query: queryRoute }, query, current);
	});
</script>

<div class="works">
	<div class="layout">
		<div class="side">
			<WorkFilters query={parsed.query} />
		</div>

		<div class="results" aria-busy={list === undefined && error === ''}>
			{#if dropNotice?.at === here}
				<p class="notice" role="status">{dropNotice.text}</p>
			{/if}
			{#if error !== ''}
				<p class="error" role="alert">{error}</p>
			{:else if list === undefined}
				<p class="muted" aria-live="polite">Loading…</p>
			{:else if list.total === 0}
				{#if searched}
					<p class="muted">No mirrored work matches these filters.</p>
				{:else}
					{@render empty()}
				{/if}
			{:else}
				<p class="muted">
					{list.total === 1 ? '1 work' : `${String(list.total)} works`}{#if pages > 1}, page {list.page} of {pages}{/if}
				</p>
				{#each list.items as w (w.id)}
					<WorkBlurb work={w} />
				{/each}
				<Pager {current} {pages} />
			{/if}
		</div>
	</div>
</div>

<style>
	/* The filters sit above the list; with room, beside it on the right, as AO3's sidebar. */
	.works {
		container: works / inline-size;
	}

	@container works (min-width: 44rem) {
		.layout {
			display: grid;
			grid-template-areas: 'results filters';
			grid-template-columns: minmax(0, 1fr) 15rem;
			gap: var(--space-4);
			align-items: start;
		}

		.results {
			grid-area: results;
		}

		.side {
			grid-area: filters;
		}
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
