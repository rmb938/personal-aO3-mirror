<!--
	A medium's fandoms (docs/part4-ui.md stage 13e), after AO3's /media/<name>/fandoms: every
	stored fandom that lists the medium as a parent, by name or by uses (?sort=uses), a page at a
	time, each linking to its tag page.
-->
<script lang="ts">
	import { page } from '$app/state';

	import { getTag, listMediumFandoms, type Tag, type TagList, TagSort, TagType } from '#lib/api/api.gen.ts';
	import { describeFailure, unreachable } from '#lib/auth/messages.ts';
	import { tagSort, tagSortHref } from '#lib/tags/sort.ts';
	import TagUses from '#lib/tags/TagUses.svelte';
	import Pager from '#lib/works/Pager.svelte';
	import { currentPage, pageCount } from '#lib/works/paging.ts';

	import type { PageProps } from './$types';

	// The `id` matcher (src/params.ts) hands over the medium's tag ID as a number.
	let { params }: PageProps = $props();

	/** Shown for a 404, or a tag that isn't a medium. */
	const notMirrored = "This medium isn't in your mirror.";
	const perPage = 100;
	const sorts = [
		{ sort: TagSort.name, label: 'Name' },
		{ sort: TagSort.uses, label: 'Uses' }
	];

	type Header = { kind: 'loading' } | { kind: 'ready'; medium: Tag } | { kind: 'failed'; text: string };
	// The type argument, so TypeScript doesn't narrow `header` to its first value. (Not named
	// `state`: with $app/state imported, svelte-check reads `$state` as that variable's store.)
	let header = $state<Header>({ kind: 'loading' });
	let list: TagList | undefined = $state();
	let listError = $state('');
	/** Count loads, so only the latest one's answer is shown. */
	let latestMedium = 0;
	let latestList = 0;

	const id = $derived(params.id);
	const sort = $derived(tagSort(page.url));
	const current = $derived(currentPage(page.url));
	const pages = $derived(list === undefined ? 1 : pageCount(list.total, perPage));
	const medium = $derived(header.kind === 'ready' ? header.medium : undefined);

	async function loadMedium(want: number): Promise<void> {
		const mine = ++latestMedium;
		header = { kind: 'loading' };
		list = undefined; // the last medium's fandoms
		try {
			const res = await getTag(want);
			if (mine !== latestMedium) {
				return; // the user has gone on to another medium
			}
			if (res.status === 200) {
				header =
					res.data.type === TagType.Media ? { kind: 'ready', medium: res.data } : { kind: 'failed', text: notMirrored };
			} else if (res.status === 404) {
				header = { kind: 'failed', text: notMirrored };
			} else if (res.status !== 401) {
				// A 401 fired onSessionLost: the layout is on its way to the login page.
				header = { kind: 'failed', text: describeFailure(res, '').text };
			}
		} catch {
			if (mine === latestMedium) {
				header = { kind: 'failed', text: unreachable };
			}
		}
	}

	async function loadList(want: number, by: TagSort, n: number): Promise<void> {
		const mine = ++latestList;
		listError = '';
		try {
			const res = await listMediumFandoms(want, { sort: by, page: n, per_page: perPage });
			if (mine !== latestList) {
				return; // the user has gone on to another page, sort or medium
			}
			if (res.status === 200) {
				list = res.data;
			} else if (res.status !== 401 && res.status !== 404) {
				// A 404 is the header's "not in your mirror"; a 401 is on its way to the login page.
				listError = describeFailure(res, '').text;
			}
		} catch {
			if (mine === latestList) {
				listError = unreachable;
			}
		}
	}

	$effect(() => {
		void loadMedium(id);
	});
	$effect(() => {
		void loadList(id, sort, current);
	});
</script>

<svelte:head>
	<title>{medium === undefined ? 'Fandoms' : `${medium.name} Fandoms`} · ao3mirror</title>
</svelte:head>

<div class="medium">
	{#if header.kind === 'loading'}
		<p class="muted" aria-live="polite">Loading…</p>
	{:else if header.kind === 'failed'}
		<p class="error" role="alert">{header.text}</p>
	{:else if medium !== undefined}
		<h1>{medium.name} Fandoms</h1>
		<nav class="sort" aria-label="Sort fandoms">
			Sort by:
			{#each sorts as s (s.sort)}
				{#if s.sort === sort}
					<strong aria-current="true">{s.label}</strong>
				{:else}
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the current URL's path, already resolved -->
					<a href={tagSortHref(page.url, s.sort)}>{s.label}</a>
				{/if}
			{/each}
		</nav>

		{#if listError !== ''}
			<p class="error" role="alert">{listError}</p>
		{:else if list === undefined}
			<p class="muted" aria-live="polite">Loading…</p>
		{:else if list.total === 0}
			<p class="muted">No mirrored fandom lists this medium.</p>
		{:else}
			<p class="muted">
				{list.total === 1 ? '1 fandom' : `${String(list.total)} fandoms`}{#if pages > 1}, page {list.page} of {pages}{/if}
			</p>
			<ol class="fandoms" aria-label="Fandoms">
				{#each list.items as f (f.id)}
					<li><TagUses tag={f} /></li>
				{/each}
			</ol>
			<Pager {current} {pages} previous="Previous" next="Next" />
		{/if}
	{/if}
</div>

<style>
	.medium {
		max-width: var(--reading-width);
		margin: 0 auto;
	}

	h1 {
		margin-bottom: var(--space-1);
	}

	.sort {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1);
	}

	.fandoms {
		list-style: none;
		padding: 0;
	}

	.muted {
		color: var(--color-muted);
	}

	.error {
		color: var(--color-accent);
	}
</style>
