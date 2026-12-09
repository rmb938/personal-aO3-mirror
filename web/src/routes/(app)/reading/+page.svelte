<!--
	Currently reading (docs/part4-ui.md stage 9c-b): the works this device has a saved place for,
	most recently saved first, 20 to a page. The rows and the paging come from the saved places;
	the API only fills in each row's blurb, one request per page for the IDs it hasn't seen yet. A
	place whose work isn't in the mirror keeps its row, with a way to forget it.
-->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';

	import { listWorks, type WorkBlurb as Blurb } from '#lib/api/api.gen.ts';
	import { describeFailure, unreachable } from '#lib/auth/messages.ts';
	import { formatTime } from '#lib/format.ts';
	import { placesPage } from '#lib/place/places.ts';
	import { forgetPlace, saved } from '#lib/place/state.svelte.ts';
	import { parseId } from '#lib/work/meta.ts';
	import WorkBlurb from '#lib/work/WorkBlurb.svelte';

	const perPage = 20;

	/** Each work's blurb once fetched, or null when the mirror doesn't have it. */
	let blurbs: ReadonlyMap<number, Blurb | null> = $state.raw(new Map());
	/** IDs asked for and not yet answered, so an effect re-run doesn't ask again. */
	let pending: ReadonlySet<number> = new Set();
	let error = $state('');

	/** The page number in the URL (?page=N), 1 when absent or not a number. */
	const asked = $derived(parseId(page.url.searchParams.get('page') ?? '') ?? 1);
	const shown = $derived(placesPage(saved.places, asked, perPage));

	function pageHref(n: number): string {
		return n === 1 ? resolve('/(app)/reading') : `${resolve('/(app)/reading')}?page=${String(n)}`;
	}

	async function load(ids: number[]): Promise<void> {
		pending = new Set([...pending, ...ids]);
		try {
			const res = await listWorks({ ids, per_page: ids.length });
			if (res.status === 200) {
				// The IDs the mirror left out are missing; the items fill in the rest.
				blurbs = new Map<number, Blurb | null>([
					...blurbs,
					...ids.map((id) => [id, null] as const),
					...res.data.items.map((w) => [w.id, w] as const)
				]);
			} else if (res.status !== 401) {
				// A 401 fired onSessionLost: the layout is on its way to the login page.
				error = describeFailure(res, '').text;
			}
		} catch {
			error = unreachable;
		} finally {
			pending = new Set([...pending].filter((id) => !ids.includes(id)));
		}
	}

	// Fetches the blurbs the page shows and doesn't have yet: the whole page on arrival, then only
	// a row moved up from the next page when one is forgotten.
	$effect(() => {
		const missing = shown.rows.map((r) => r.id).filter((id) => !blurbs.has(id) && !pending.has(id));
		if (missing.length > 0 && error === '') {
			void load(missing);
		}
	});
</script>

<svelte:head>
	<title>Currently reading · ao3mirror</title>
</svelte:head>

<div class="reading">
	<h1>Currently reading</h1>
	{#if saved.places.size === 0}
		<p>No saved places on this device. While reading a work, use “Save my place” to keep your place here.</p>
	{:else if error !== ''}
		<p class="error" role="alert">{error}</p>
		<!-- Clearing the error lets the effect ask for the page's blurbs again. -->
		<button
			type="button"
			onclick={() => {
				error = '';
			}}
		>
			Try again
		</button>
	{:else}
		<p class="muted">
			{saved.places.size === 1 ? '1 saved place' : `${String(saved.places.size)} saved places`}{#if shown.pages > 1},
				page
				{shown.page} of {shown.pages}{/if}
		</p>
		{#each shown.rows as { id, place } (id)}
			{@const blurb = blurbs.get(id)}
			{#if blurb === undefined}
				<p class="muted row" aria-live="polite">Loading…</p>
			{:else if blurb === null}
				<article class="blurb missing" aria-label="Work {id}">
					<p>Work {id} is no longer in your mirror.</p>
					<p class="place">
						<span class="muted">Saved {formatTime(place.savedAt)}</span>
						<button
							type="button"
							onclick={() => {
								forgetPlace(id);
							}}
						>
							Forget
						</button>
					</p>
				</article>
			{:else}
				<WorkBlurb work={blurb} savedTime />
			{/if}
		{/each}
		{#if shown.pages > 1}
			<nav class="pager" aria-label="Pages">
				{#if shown.page > 1}
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pageHref resolves -->
					<a href={pageHref(shown.page - 1)} rel="prev">← Newer</a>
				{/if}
				{#if shown.page < shown.pages}
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pageHref resolves -->
					<a href={pageHref(shown.page + 1)} rel="next">Older →</a>
				{/if}
			</nav>
		{/if}
	{/if}
</div>

<style>
	.reading {
		max-width: var(--reading-width);
		margin: 0 auto;
	}

	/* Laid out like a WorkBlurb's row, so a missing work keeps its place in the list. */
	.missing {
		padding: var(--space-2) 0 var(--space-3);
		border-bottom: 1px solid var(--color-muted);
	}

	.missing p {
		margin: 0;
	}

	.missing .place {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1) var(--space-2);
		align-items: baseline;
		margin-top: var(--space-1);
	}

	.place button {
		font-size: 0.875rem;
	}

	.row {
		padding: var(--space-2) 0;
	}

	.pager {
		display: flex;
		justify-content: space-between;
		margin-top: var(--space-3);
	}

	/* Alone on the first page, Older still sits on the right. */
	.pager [rel='next'] {
		margin-inline-start: auto;
	}

	.muted {
		color: var(--color-muted);
	}

	.error {
		color: var(--color-accent);
	}
</style>
