<!--
	A list of works a page at a time (docs/part4-ui.md stage 13a): the total, the blurbs and the
	pager, with loading and error states. The page comes from the URL (?page=N); `load` fetches it,
	so each list (all works, a tag's, a creator's) brings its own route. A new `load` (a changed
	sort or filter) fetches again.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';

	import { page } from '$app/state';

	import type { listWorksResponse, WorkList } from '#lib/api/api.gen.ts';
	import { describeFailure, unreachable } from '#lib/auth/messages.ts';
	import WorkBlurb from '#lib/work/WorkBlurb.svelte';

	import Pager from './Pager.svelte';
	import { currentPage, pageCount } from './paging.ts';

	interface Props {
		/** Fetches one page. Any works-list route's response fits: they share WorkList. */
		load: (page: number, perPage: number) => Promise<listWorksResponse>;
		/** Shown in place of the list when it has no works. */
		empty: Snippet;
	}

	let { load, empty }: Props = $props();

	const perPage = 20;

	let list: WorkList | undefined = $state();
	let error = $state('');
	/** Counts fetches, so only the latest one's answer is shown. */
	let latest = 0;

	const current = $derived(currentPage(page.url));
	const pages = $derived(list === undefined ? 1 : pageCount(list.total, perPage));

	async function fetchPage(fetcher: Props['load'], n: number): Promise<void> {
		const mine = ++latest;
		error = '';
		try {
			const res = await fetcher(n, perPage);
			if (mine !== latest) {
				return; // the user has gone on to another page or list
			}
			if (res.status === 200) {
				list = res.data;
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
		void fetchPage(load, current);
	});
</script>

{#if error !== ''}
	<p class="error" role="alert">{error}</p>
{:else if list === undefined}
	<p class="muted" aria-live="polite">Loading…</p>
{:else if list.total === 0}
	{@render empty()}
{:else}
	<p class="muted">
		{list.total === 1 ? '1 work' : `${String(list.total)} works`}{#if pages > 1}, page {list.page} of {pages}{/if}
	</p>
	{#each list.items as w (w.id)}
		<WorkBlurb work={w} />
	{/each}
	<Pager {current} {pages} />
{/if}

<style>
	.muted {
		color: var(--color-muted);
	}

	.error {
		color: var(--color-accent);
	}
</style>
