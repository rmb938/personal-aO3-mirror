<!--
	A works list's "Sort and filter" panel (docs/part4-ui.md Part 4b, stages 14a and 14b-2), after
	AO3's filter sidebar, with tags to include and exclude picked by name (TagPicker). It shows the URL's sort and filters, and on submit (never per keystroke) goes
	to the list's URL with the new ones, back on page 1. Beside the list on wide screens; on narrow
	ones it stays shut behind a Filters button.
-->
<script lang="ts">
	import { SvelteMap } from 'svelte/reactivity';

	import { goto } from '$app/navigation';
	import { page } from '$app/state';

	import { queryTags, SortDirection, type TagListItem, type WorkQueryRequest, WorkSort } from '#lib/api/api.gen.ts';
	import { defaultDirection, defaultSort, searchTextProblem, workQueryHref } from '#lib/search/works.ts';

	import TagPicker from './TagPicker.svelte';

	interface Props {
		/** The sort and filters the list shows (the URL's). */
		query: WorkQueryRequest;
	}

	let { query }: Props = $props();

	/** A yes/no filter's radio value: either (''), yes ('1') or no ('0'), as in the URL. */
	type Flag = '' | '1' | '0';

	interface Form {
		q: string;
		/** undefined until chosen: then the API's default for the search text shows. */
		sort: WorkSort | undefined;
		/** undefined until chosen: then the default for the sort shows. */
		direction: SortDirection | undefined;
		tagIds: number[];
		excludeTagIds: number[];
		complete: Flag;
		crossover: Flag;
		fetched: Flag;
		singleChapter: boolean;
	}

	/** AO3's sort options, in its order. */
	const sorts: [WorkSort, string][] = [
		[WorkSort.best_match, 'Best Match'],
		[WorkSort.creator, 'Creator'],
		[WorkSort.title, 'Title'],
		[WorkSort.published, 'Date Posted'],
		[WorkSort.revised, 'Date Updated'],
		[WorkSort.words, 'Word Count'],
		[WorkSort.hits, 'Hits'],
		[WorkSort.kudos, 'Kudos'],
		[WorkSort.comments, 'Comments'],
		[WorkSort.bookmarks, 'Bookmarks']
	];

	const flag = (v: boolean | undefined): Flag => (v === undefined ? '' : v ? '1' : '0');
	const unflag = (f: Flag): boolean | undefined => (f === '' ? undefined : f === '1');

	function toForm(from: WorkQueryRequest): Form {
		return {
			q: from.q ?? '',
			sort: from.sort,
			direction: from.direction,
			tagIds: [...(from.tag_ids ?? [])],
			excludeTagIds: [...(from.exclude_tag_ids ?? [])],
			complete: flag(from.complete),
			crossover: flag(from.crossover),
			fetched: flag(from.fetched),
			singleChapter: from.single_chapter === true
		};
	}

	const uid = $props.id();
	let form = $state<Form>(toForm({}));
	let qError = $state('');
	/** Whether the panel is open on a narrow screen (a wide one always shows it). */
	let open = $state(false);
	let qInput: HTMLInputElement | undefined = $state();

	/**
	 * The chosen tags by ID, as far as known: from the picker, or looked up for a URL's IDs. null
	 * for an ID the mirror doesn't have. Kept across URLs, so a tag is looked up once.
	 */
	const names = new SvelteMap<number, TagListItem | null>();
	/** Why the chosen tags' names couldn't be loaded, or empty. */
	let namesError = $state('');

	// Back, Forward or a link changed the URL: show what it holds.
	$effect.pre(() => {
		form = toForm(query);
		qError = '';
	});

	/** IDs being looked up, so a lookup isn't sent twice. Not reactive: `names` re-runs the effect. */
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping the effect must not track
	const loading = new Set<number>();

	// The URL's tags the panel has no names for: one QUERY /tags for all of them.
	$effect(() => {
		const unknown = [...(query.tag_ids ?? []), ...(query.exclude_tag_ids ?? [])].filter(
			(id) => !names.has(id) && !loading.has(id)
		);
		if (unknown.length > 0) {
			void loadNames(unknown);
		}
	});

	async function loadNames(ids: number[]): Promise<void> {
		namesError = '';
		for (const id of ids) {
			loading.add(id);
		}
		try {
			// At most 40 IDs (20 in each list), so one page holds them all.
			const res = await queryTags({ ids }, { page: 1, per_page: ids.length });
			if (res.status === 200) {
				for (const id of ids) {
					names.set(id, res.data.items.find((t) => t.id === id) ?? null);
				}
			} else if (res.status === 429) {
				namesError = "Searching too fast to load the chosen tags' names. Reload in a moment.";
			} else if (res.status !== 401) {
				// A 401 fired onSessionLost: the layout is on its way to the login page.
				namesError = "Couldn't load the chosen tags' names.";
			}
		} catch {
			namesError = "Couldn't load the chosen tags' names.";
		} finally {
			for (const id of ids) {
				loading.delete(id);
			}
		}
	}

	const taken = $derived(new Set([...form.tagIds, ...form.excludeTagIds]));

	/** A tag list's picker handlers: what it picks joins `list`, what it removes leaves it. */
	function tagList(list: 'tagIds' | 'excludeTagIds') {
		return {
			pick: (tag: TagListItem): void => {
				names.set(tag.id, tag);
				if (!taken.has(tag.id)) {
					form[list] = [...form[list], tag.id];
				}
			},
			remove: (id: number): void => {
				form[list] = form[list].filter((x) => x !== id);
			}
		};
	}
	const includes = tagList('tagIds');
	const excludes = tagList('excludeTagIds');

	const q = $derived(form.q.trim());
	const shownSort = $derived(form.sort ?? defaultSort(q));
	const shownDirection = $derived(form.direction ?? defaultDirection(shownSort));
	const filtered = $derived(Object.values(query).some((v) => v !== undefined));

	function changeSort(e: Event & { currentTarget: HTMLSelectElement }): void {
		form.sort = e.currentTarget.value as WorkSort;
		// The old direction may mean the opposite in the new order (A to Z, but fewest words).
		form.direction = undefined;
	}

	function changeDirection(e: Event & { currentTarget: HTMLSelectElement }): void {
		form.direction = e.currentTarget.value as SortDirection;
	}

	/** The form as a query, without what is the API's default anyway (a shorter URL). */
	function toQuery(): WorkQueryRequest {
		const out: WorkQueryRequest = {};
		if (q !== '') {
			out.q = q;
		}
		// Best match without search text falls back to the default, date updated.
		const sort = form.sort === WorkSort.best_match && q === '' ? undefined : form.sort;
		const effective = sort ?? defaultSort(q);
		if (sort !== undefined && sort !== defaultSort(q)) {
			out.sort = sort;
		}
		if (form.direction !== undefined && form.direction !== defaultDirection(effective)) {
			out.direction = form.direction;
		}
		if (form.tagIds.length > 0) {
			out.tag_ids = form.tagIds;
		}
		if (form.excludeTagIds.length > 0) {
			out.exclude_tag_ids = form.excludeTagIds;
		}
		const complete = unflag(form.complete);
		const crossover = unflag(form.crossover);
		const fetched = unflag(form.fetched);
		if (complete !== undefined) {
			out.complete = complete;
		}
		if (crossover !== undefined) {
			out.crossover = crossover;
		}
		if (form.singleChapter) {
			out.single_chapter = true;
		}
		if (fetched !== undefined) {
			out.fetched = fetched;
		}
		return out;
	}

	async function submit(e: SubmitEvent): Promise<void> {
		e.preventDefault();
		qError = q === '' ? '' : (searchTextProblem(q) ?? '');
		if (qError !== '') {
			qInput?.focus();
			return;
		}
		open = false;
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- the current URL's path, already resolved
		await goto(workQueryHref(page.url, toQuery()));
	}
</script>

<div class="filters">
	<button type="button" class="toggle" aria-expanded={open} aria-controls="{uid}-form" onclick={() => (open = !open)}>
		Filters
	</button>

	<form id="{uid}-form" class:open aria-label="Sort and filter" onsubmit={submit}>
		<label class="field">
			Sort by
			<select value={shownSort} onchange={changeSort}>
				{#each sorts as [value, label] (value)}
					<option {value} disabled={value === WorkSort.best_match && q === ''}>{label}</option>
				{/each}
			</select>
		</label>

		<label class="field">
			Direction
			<select value={shownDirection} onchange={changeDirection}>
				<option value={SortDirection.desc}>Descending</option>
				<option value={SortDirection.asc}>Ascending</option>
			</select>
		</label>

		<TagPicker
			label="Tags to include"
			ids={form.tagIds}
			{names}
			{taken}
			onpick={includes.pick}
			onremove={includes.remove}
		/>
		<TagPicker
			label="Tags to exclude"
			ids={form.excludeTagIds}
			{names}
			{taken}
			onpick={excludes.pick}
			onremove={excludes.remove}
		/>
		{#if namesError !== ''}
			<p class="error" role="alert">{namesError}</p>
		{/if}

		<fieldset>
			<legend>Completion status</legend>
			<label><input type="radio" name="{uid}-complete" value="" bind:group={form.complete} /> All works</label>
			<label>
				<input type="radio" name="{uid}-complete" value="1" bind:group={form.complete} /> Complete works only
			</label>
			<label>
				<input type="radio" name="{uid}-complete" value="0" bind:group={form.complete} /> Works in progress only
			</label>
		</fieldset>

		<fieldset>
			<legend>Crossovers</legend>
			<label>
				<input type="radio" name="{uid}-crossover" value="" bind:group={form.crossover} /> Include crossovers
			</label>
			<label>
				<input type="radio" name="{uid}-crossover" value="0" bind:group={form.crossover} /> Exclude crossovers
			</label>
			<label><input type="radio" name="{uid}-crossover" value="1" bind:group={form.crossover} /> Only crossovers</label>
		</fieldset>

		<fieldset>
			<legend>Mirrored text</legend>
			<label><input type="radio" name="{uid}-fetched" value="" bind:group={form.fetched} /> All works</label>
			<label><input type="radio" name="{uid}-fetched" value="1" bind:group={form.fetched} /> Text mirrored</label>
			<label>
				<input type="radio" name="{uid}-fetched" value="0" bind:group={form.fetched} /> Text not mirrored yet
			</label>
		</fieldset>

		<label class="check"><input type="checkbox" bind:checked={form.singleChapter} /> Only single-chapter works</label>

		<label class="field">
			Search within results
			<input
				type="search"
				bind:this={qInput}
				bind:value={form.q}
				maxlength={256}
				aria-invalid={qError !== ''}
				aria-describedby={qError === '' ? undefined : `${uid}-q-error`}
			/>
		</label>
		{#if qError !== ''}
			<p id="{uid}-q-error" class="error" role="alert">{qError}</p>
		{/if}

		<div class="actions">
			<button type="submit">Sort and filter</button>
			{#if filtered}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the current URL's path, already resolved -->
				<a href={workQueryHref(page.url, {})}>Clear filters</a>
			{/if}
		</div>
	</form>
</div>

<style>
	/* The list's container query (WorkList) decides: wide shows the form, narrow the button. */
	form {
		display: none;
		padding: var(--space-3);
		border: 1px solid var(--color-muted);
		border-radius: var(--space-1);
	}

	form.open {
		display: block;
	}

	.toggle {
		margin-bottom: var(--space-2);
	}

	@container works (min-width: 44rem) {
		form {
			display: block;
		}

		.toggle {
			display: none;
		}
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

	fieldset label,
	.check {
		display: block;
	}

	.check {
		margin-bottom: var(--space-3);
	}

	.error {
		margin-top: calc(-1 * var(--space-2));
		color: var(--color-accent);
		font-size: 0.875rem;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2) var(--space-3);
		align-items: center;
	}
</style>
