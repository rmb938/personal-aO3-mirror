<!--
	The sources (docs/part4-ui.md stage 15a): every AO3 listing or work the mirror follows, a
	page at a time, with its state, how far its works are mirrored, its next poll and last error.
	Sources are added at /sources/new (stage 16b); they are paused, resumed and removed from the
	CLI.
-->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';

	import { listSources, type SourceList } from '#lib/api/api.gen.ts';
	import { describeFailure, plural, unreachable } from '#lib/auth/messages.ts';
	import { sourceStateLabels, sourceTitle } from '#lib/ops/format.ts';
	import When from '#lib/ops/When.svelte';
	import Pager from '#lib/works/Pager.svelte';
	import { currentPage, pageCount } from '#lib/works/paging.ts';

	const perPage = 50;

	let list: SourceList | undefined = $state();
	let error = $state('');
	/** Counts fetches, so only the latest one's answer is shown. */
	let latest = 0;

	const current = $derived(currentPage(page.url));
	const pages = $derived(list === undefined ? 1 : pageCount(list.total, perPage));

	async function fetchPage(n: number): Promise<void> {
		const mine = ++latest;
		error = '';
		try {
			const res = await listSources({ page: n, per_page: perPage });
			if (mine !== latest) {
				return; // the user has gone on to another page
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
		void fetchPage(current);
	});
</script>

<svelte:head>
	<title>Sources · ao3mirror</title>
</svelte:head>

<div class="sources">
	<h1>Sources</h1>
	<p><a href={resolve('/(app)/sources/new')}>Add a source</a></p>
	{#if error !== ''}
		<p class="error" role="alert">{error}</p>
	{:else if list === undefined}
		<p class="muted" aria-live="polite">Loading…</p>
	{:else if list.total === 0}
		<p class="muted">The mirror has no sources yet.</p>
	{:else}
		<p>{plural(list.total, 'source')}</p>
		<div class="table-scroll">
			<table class="data" aria-label="Sources">
				<thead>
					<tr>
						<th scope="col">Source</th>
						<th scope="col">State</th>
						<th scope="col" class="number">Mirrored</th>
						<th scope="col" class="number">On AO3</th>
						<th scope="col">Next poll</th>
						<th scope="col">Last error</th>
					</tr>
				</thead>
				<tbody>
					{#each list.items as s (s.id)}
						<tr>
							<td class="title">
								<a href={resolve('/(app)/sources/[id=id]', { id: s.id })}>{sourceTitle(s)}</a>
								{#if s.filters.length > 0}
									<span class="muted">({plural(s.filters.length, 'filter')})</span>
								{/if}
							</td>
							<td>{sourceStateLabels[s.state]}</td>
							<td class="number">{s.fetched_works.toLocaleString()}</td>
							<td class="number">{s.total_works === null ? '?' : s.total_works.toLocaleString()}</td>
							<td><When at={s.next_poll_at} none="" /></td>
							<td class="wrap">{s.last_error ?? ''}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
		<Pager {current} {pages} previous="Previous" next="Next" />
	{/if}
</div>

<style>
	.sources {
		max-width: var(--list-page-width);
		margin: 0 auto;
	}

	.title {
		min-width: 12rem;
		overflow-wrap: anywhere;
	}

	.wrap {
		min-width: 10rem;
		overflow-wrap: anywhere;
	}

	.muted {
		color: var(--color-muted);
	}

	.error {
		color: var(--color-accent);
	}
</style>
