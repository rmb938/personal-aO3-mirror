<!--
	The tag search (docs/part4-ui.md stage 14d), after AO3's /tags/search: tags by name, type and
	wrangling status, sorted by name or uses, each linking to its tag page. The search is in the
	URL (#lib/search/tags.ts) and runs on submit; with nothing set it lists every stored tag. Every
	load is a QUERY /tags, so it counts against the search rate limit.
-->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';

	import {
		queryTags,
		SortDirection,
		type TagListItem,
		type TagQueryRequest,
		TagSort,
		type TagType
	} from '#lib/api/api.gen.ts';
	import { tagNameCaps } from '#lib/search/names.ts';
	import SearchResults from '#lib/search/SearchResults.svelte';
	import { defaultTagDirection, parseTagSearch, tagNameProblem, tagSearchHref, tagTypes } from '#lib/search/tags.ts';
	import TagUses from '#lib/tags/TagUses.svelte';
	import { tagTypeLabel } from '#lib/work/meta.ts';

	/** The wrangling status radio's value: any (''), canonical ('1') or not ('0'), as in the URL. */
	type Canonical = '' | '1' | '0';

	interface Form {
		name: string;
		types: TagType[];
		canonical: Canonical;
		sort: TagSort;
		/** undefined until chosen: then the default for the sort shows. */
		direction: SortDirection | undefined;
	}

	function toForm(from: TagQueryRequest): Form {
		return {
			name: from.name ?? '',
			types: [...(from.types ?? [])],
			canonical: from.canonical === undefined ? '' : from.canonical ? '1' : '0',
			sort: from.sort ?? TagSort.name,
			direction: from.direction
		};
	}

	const uid = $props.id();
	const parsed = $derived(parseTagSearch(page.url));
	const filtered = $derived(
		parsed.query.name !== undefined || parsed.query.types !== undefined || parsed.query.canonical !== undefined
	);
	const searched = $derived(Object.values(parsed.query).some((v) => v !== undefined));
	let form = $state<Form>(toForm({}));
	let nameError = $state('');

	// Back, Forward or a link changed the URL: show what it holds.
	$effect.pre(() => {
		form = toForm(parsed.query);
		nameError = '';
	});

	const name = $derived(form.name.trim());
	const shownDirection = $derived(form.direction ?? defaultTagDirection(form.sort));

	function changeSort(e: Event & { currentTarget: HTMLSelectElement }): void {
		form.sort = e.currentTarget.value as TagSort;
		// The old direction may mean the opposite in the new order (A to Z, but fewest uses).
		form.direction = undefined;
	}

	/** The form as a search, without what is the API's default anyway (a shorter URL). */
	function toQuery(): TagQueryRequest {
		const out: TagQueryRequest = {};
		if (name !== '') {
			out.name = name;
		}
		if (form.types.length > 0) {
			out.types = form.types;
		}
		if (form.canonical !== '') {
			out.canonical = form.canonical === '1';
		}
		if (form.sort !== TagSort.name) {
			out.sort = form.sort;
		}
		if (form.direction !== undefined && form.direction !== defaultTagDirection(form.sort)) {
			out.direction = form.direction;
		}
		return out;
	}

	async function submit(e: SubmitEvent): Promise<void> {
		e.preventDefault();
		nameError = (name === '' ? undefined : tagNameProblem(name)) ?? '';
		if (nameError !== '') {
			document.getElementById(`${uid}-name`)?.focus();
			return;
		}
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- the current URL's path, already resolved
		await goto(tagSearchHref(page.url, toQuery()));
	}
</script>

<svelte:head>
	<title>Tags · ao3mirror</title>
</svelte:head>

<div class="search">
	<h1>Tags</h1>

	<form aria-label="Search tags" onsubmit={submit}>
		<div class="field">
			<label for="{uid}-name">Tag name</label>
			<input
				id="{uid}-name"
				type="search"
				bind:value={form.name}
				maxlength={tagNameCaps.maxRunes}
				aria-invalid={nameError !== ''}
				aria-describedby={nameError === '' ? undefined : `${uid}-name-error`}
			/>
			{#if nameError !== ''}
				<p id="{uid}-name-error" class="error" role="alert">{nameError}</p>
			{/if}
		</div>

		<fieldset class="types" aria-describedby="{uid}-types-hint">
			<legend>Types</legend>
			{#each tagTypes as t (t)}
				<label><input type="checkbox" value={t} bind:group={form.types} /> {tagTypeLabel(t, 1)}</label>
			{/each}
			<p id="{uid}-types-hint" class="hint">None ticked: any type.</p>
		</fieldset>

		<fieldset aria-describedby="{uid}-canonical-hint">
			<legend>Wrangling status</legend>
			<label><input type="radio" name="{uid}-canonical" value="" bind:group={form.canonical} /> Any</label>
			<label><input type="radio" name="{uid}-canonical" value="1" bind:group={form.canonical} /> Canonical</label>
			<label><input type="radio" name="{uid}-canonical" value="0" bind:group={form.canonical} /> Not canonical</label>
			<p id="{uid}-canonical-hint" class="hint">A tag whose AO3 page wasn't read shows only under Any.</p>
		</fieldset>

		<div class="sorting">
			<label class="field">
				Sort by
				<select value={form.sort} onchange={changeSort}>
					<option value={TagSort.name}>Name</option>
					<option value={TagSort.uses}>Uses</option>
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
			<button type="submit">Search tags</button>
			{#if searched}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the current URL's path, already resolved -->
				<a href={tagSearchHref(page.url, {})}>Clear search</a>
			{/if}
		</div>
	</form>

	<SearchResults
		query={parsed.query}
		dropped={parsed.dropped}
		{filtered}
		load={queryTags}
		perPage={50}
		noun={['tag', 'tags']}
	>
		{#snippet item(tag: TagListItem)}
			{tagTypeLabel(tag.type, 1)}: <TagUses {tag} />
		{/snippet}
		{#snippet empty()}
			<p class="muted">No tags are mirrored yet.</p>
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

	fieldset {
		margin: 0 0 var(--space-3);
		padding: 0;
		border: none;
	}

	legend {
		margin-bottom: var(--space-1);
		padding: 0;
		font-weight: bold;
	}

	fieldset label {
		display: inline-block;
		margin-inline-end: var(--space-3);
	}

	.sorting {
		display: flex;
		flex-wrap: wrap;
		gap: 0 var(--space-3);
	}

	.hint {
		margin: var(--space-1) 0 0;
		color: var(--color-muted);
		font-size: 0.875rem;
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
