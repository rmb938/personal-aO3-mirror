<!--
	The creator search (docs/part4-ui.md stage 14d): creators (pseuds) by words in their pseud or
	login, sorted by name or by how many mirrored works they are on, each linking to its creator
	page. The search is in the URL (#lib/search/creators.ts) and runs on submit; with nothing set it
	lists every stored creator. Every load is a QUERY /creators, so it counts against the search
	rate limit.
-->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';

	import {
		type Creator,
		type CreatorQueryRequest,
		CreatorSort,
		queryCreators,
		SortDirection
	} from '#lib/api/api.gen.ts';
	import { plural } from '#lib/auth/messages.ts';
	import {
		creatorNameProblem,
		creatorSearchHref,
		defaultCreatorDirection,
		parseCreatorSearch
	} from '#lib/search/creators.ts';
	import { creatorNameCaps } from '#lib/search/names.ts';
	import SearchResults from '#lib/search/SearchResults.svelte';

	interface Form {
		name: string;
		sort: CreatorSort;
		/** undefined until chosen: then the default for the sort shows. */
		direction: SortDirection | undefined;
	}

	function toForm(from: CreatorQueryRequest): Form {
		return { name: from.name ?? '', sort: from.sort ?? CreatorSort.name, direction: from.direction };
	}

	const uid = $props.id();
	const parsed = $derived(parseCreatorSearch(page.url));
	const filtered = $derived(parsed.query.name !== undefined);
	let form = $state<Form>(toForm({}));
	let nameError = $state('');

	// Back, Forward or a link changed the URL: show what it holds.
	$effect.pre(() => {
		form = toForm(parsed.query);
		nameError = '';
	});

	const name = $derived(form.name.trim());
	const shownDirection = $derived(form.direction ?? defaultCreatorDirection(form.sort));
	const searched = $derived(Object.values(parsed.query).some((v) => v !== undefined));

	function changeSort(e: Event & { currentTarget: HTMLSelectElement }): void {
		form.sort = e.currentTarget.value as CreatorSort;
		// The old direction may mean the opposite in the new order (A to Z, but fewest works).
		form.direction = undefined;
	}

	/** The form as a search, without what is the API's default anyway (a shorter URL). */
	function toQuery(): CreatorQueryRequest {
		const out: CreatorQueryRequest = {};
		if (name !== '') {
			out.name = name;
		}
		if (form.sort !== CreatorSort.name) {
			out.sort = form.sort;
		}
		if (form.direction !== undefined && form.direction !== defaultCreatorDirection(form.sort)) {
			out.direction = form.direction;
		}
		return out;
	}

	async function submit(e: SubmitEvent): Promise<void> {
		e.preventDefault();
		nameError = (name === '' ? undefined : creatorNameProblem(name)) ?? '';
		if (nameError !== '') {
			document.getElementById(`${uid}-name`)?.focus();
			return;
		}
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- the current URL's path, already resolved
		await goto(creatorSearchHref(page.url, toQuery()));
	}
</script>

<svelte:head>
	<title>Creators · ao3mirror</title>
</svelte:head>

<div class="search">
	<h1>Creators</h1>

	<form aria-label="Search creators" onsubmit={submit}>
		<div class="field">
			<label for="{uid}-name">Name</label>
			<input
				id="{uid}-name"
				type="search"
				bind:value={form.name}
				maxlength={creatorNameCaps.maxRunes}
				aria-invalid={nameError !== ''}
				aria-describedby={nameError === '' ? `${uid}-name-hint` : `${uid}-name-error`}
			/>
			<span id="{uid}-name-hint" class="hint">Words in the pseud or the AO3 login</span>
			{#if nameError !== ''}
				<p id="{uid}-name-error" class="error" role="alert">{nameError}</p>
			{/if}
		</div>

		<div class="sorting">
			<label class="field">
				Sort by
				<select value={form.sort} onchange={changeSort}>
					<option value={CreatorSort.name}>Name</option>
					<option value={CreatorSort.works}>Works</option>
				</select>
			</label>
			<label class="field">
				Direction
				<select value={shownDirection} onchange={(e) => (form.direction = e.currentTarget.value as SortDirection)}>
					<option value={SortDirection.asc}>Ascending</option>
					<option value={SortDirection.desc}>Descending</option>
				</select>
			</label>
		</div>

		<div class="actions">
			<button type="submit">Search creators</button>
			{#if searched}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the current URL's path, already resolved -->
				<a href={creatorSearchHref(page.url, {})}>Clear search</a>
			{/if}
		</div>
	</form>

	<SearchResults
		query={parsed.query}
		dropped={parsed.dropped}
		{filtered}
		load={queryCreators}
		perPage={50}
		noun={['creator', 'creators']}
	>
		{#snippet item(creator: Creator)}
			<a href={resolve('/(app)/creators/[id=id]', { id: creator.id })}>{creator.pseud}</a>
			{#if creator.user !== creator.pseud}({creator.user}){/if}
			· {plural(creator.works, 'work')}
		{/snippet}
		{#snippet empty()}
			<p class="muted">No creators are mirrored yet.</p>
		{/snippet}
	</SearchResults>
</div>

<style>
	.search {
		max-width: var(--reading-width);
		margin: 0 auto;
	}

	form {
		margin-bottom: var(--space-4);
		padding: var(--space-3);
		border: 1px solid var(--color-muted);
		border-radius: var(--space-1);
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
		margin-bottom: var(--space-3);
		font-weight: bold;
	}

	select,
	input[type='search'] {
		font-weight: normal;
	}

	.sorting {
		display: flex;
		flex-wrap: wrap;
		gap: 0 var(--space-3);
	}

	.hint {
		color: var(--color-muted);
		font-size: 0.875rem;
		font-weight: normal;
	}

	.error {
		margin: 0;
		color: var(--color-accent);
		font-size: 0.875rem;
		font-weight: normal;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2) var(--space-3);
		align-items: center;
	}

	.muted {
		color: var(--color-muted);
	}
</style>
