<!--
	A works list's "Sort and filter" panel (docs/part4-ui.md Part 4b, stages 14a to 14c), after
	AO3's filter sidebar, with tags to include and exclude picked by name (TagPicker). It shows the
	URL's sort and filters, and on submit (never per keystroke) goes to the list's URL with the new
	ones, back on page 1. Beside the list on wide screens; on narrow ones it stays shut behind a
	Filters button. The filters AO3's sidebar lacks (the other counts, Date Posted, status) are
	under "More filters", open when one is set.
-->
<script lang="ts">
	import { tick } from 'svelte';
	import { SvelteMap } from 'svelte/reactivity';

	import { goto } from '$app/navigation';
	import { page } from '$app/state';

	import {
		queryTags,
		SortDirection,
		type TagListItem,
		type WorkQueryRequest,
		type WorkQueryRequestStatusesItem,
		WorkSort
	} from '#lib/api/api.gen.ts';
	import {
		type CountField,
		countFields,
		countRange,
		type DateField,
		dateFields,
		dateRange,
		defaultDirection,
		defaultSort,
		languageProblem,
		maxCount,
		maxLanguageRunes,
		searchTextProblem,
		workQueryHref,
		workStatuses
	} from '#lib/search/works.ts';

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
		language: string;
		statuses: WorkQueryRequestStatusesItem[];
		/** A number input's value: null when empty (Svelte's binding), undefined before any. */
		counts: Record<CountField, { min: number | null | undefined; max: number | null | undefined }>;
		/** A date input's value (YYYY-MM-DD): '' when empty. */
		dates: Record<DateField, { from: string; to: string }>;
	}

	/** The fields a submit can refuse, each with its message under it. */
	type ErrorKey = 'q' | 'language' | CountField | DateField;

	const countLabels: Record<CountField, string> = {
		words: 'Word Count',
		kudos: 'Kudos',
		hits: 'Hits',
		comments: 'Comments',
		bookmarks: 'Bookmarks'
	};
	const dateLabels: Record<DateField, string> = { revised: 'Date Updated', published: 'Date Posted' };
	const statusLabels: Record<WorkQueryRequestStatusesItem, string> = {
		ok: 'On AO3',
		deleted: 'Deleted from AO3',
		hidden: 'Hidden by AO3',
		restricted: 'Signed-in AO3 users only',
		unrevealed: 'In an unrevealed collection'
	};

	/** The ranges AO3's sidebar has; the rest are under More filters. */
	const sidebarCounts: CountField[] = ['words'];
	const moreCounts = countFields.filter((f) => !sidebarCounts.includes(f));
	const sidebarDates: DateField[] = ['revised'];
	const moreDates = dateFields.filter((f) => !sidebarDates.includes(f));

	/** Whether `from` sets a filter that is under More filters. */
	function setsMore(from: WorkQueryRequest): boolean {
		return (
			moreCounts.some((f) => from[f] !== undefined) ||
			moreDates.some((f) => from[f] !== undefined) ||
			from.statuses !== undefined
		);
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
			singleChapter: from.single_chapter === true,
			language: from.language ?? '',
			statuses: [...(from.statuses ?? [])],
			counts: Object.fromEntries(
				countFields.map((f) => [f, { min: from[f]?.min, max: from[f]?.max }])
			) as Form['counts'],
			dates: Object.fromEntries(
				dateFields.map((f) => [f, { from: from[f]?.from ?? '', to: from[f]?.to ?? '' }])
			) as Form['dates']
		};
	}

	const uid = $props.id();
	let form = $state<Form>(toForm({}));
	let errors = $state<Partial<Record<ErrorKey, string>>>({});
	/** Whether the panel is open on a narrow screen (a wide one always shows it). */
	let open = $state(false);
	/** Whether More filters is open. */
	let more = $state(false);

	/** The ID of the input a field's error is about (the first, for a range). */
	const inputId = (key: ErrorKey) => `${uid}-${key}`;
	const errorId = (key: ErrorKey) => `${uid}-${key}-error`;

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
		errors = {};
		// Opened by the reader, it stays open; a URL with one of its filters opens it.
		if (setsMore(query)) {
			more = true;
		}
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
	const language = $derived(form.language.trim());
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

	/** The count range `f`'s inputs hold: undefined when both are empty, null when they cross. */
	function formCountRange(f: CountField) {
		return countRange(form.counts[f].min ?? undefined, form.counts[f].max ?? undefined);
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
		if (language !== '') {
			out.language = language;
		}
		// In the API's order, whatever order they were ticked in.
		const statuses = workStatuses.filter((s) => form.statuses.includes(s));
		if (statuses.length > 0) {
			out.statuses = statuses;
		}
		// submit() has checked that no range crosses.
		for (const f of countFields) {
			const range = formCountRange(f);
			if (range) {
				out[f] = range;
			}
		}
		for (const f of dateFields) {
			const range = dateRange(form.dates[f].from, form.dates[f].to);
			if (range) {
				out[f] = range;
			}
		}
		return out;
	}

	/** Why the form can't be submitted, by field: what the inputs' own checks don't cover. */
	function check(): Partial<Record<ErrorKey, string>> {
		const found: Partial<Record<ErrorKey, string>> = {};
		const qProblem = q === '' ? undefined : searchTextProblem(q);
		if (qProblem !== undefined) {
			found.q = qProblem;
		}
		const languageError = language === '' ? undefined : languageProblem(language);
		if (languageError !== undefined) {
			found.language = languageError;
		}
		for (const f of countFields) {
			if (formCountRange(f) === null) {
				found[f] = 'From must not be more than To.';
			}
		}
		for (const f of dateFields) {
			if (dateRange(form.dates[f].from, form.dates[f].to) === null) {
				found[f] = 'From must not be after To.';
			}
		}
		return found;
	}

	async function submit(e: SubmitEvent): Promise<void> {
		e.preventDefault();
		errors = check();
		// The first in the form's order.
		const first = ([...sidebarCounts, ...sidebarDates, 'q', 'language', ...moreCounts, ...moreDates] as const).find(
			(key) => errors[key] !== undefined
		);
		if (first !== undefined) {
			if ((moreCounts as ErrorKey[]).includes(first) || (moreDates as ErrorKey[]).includes(first)) {
				more = true;
				await tick();
			}
			document.getElementById(inputId(first))?.focus();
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

	<form id="{uid}-form" class={{ open }} aria-label="Sort and filter" onsubmit={submit}>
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

		{#each sidebarCounts as f (f)}
			{@render counts(f)}
		{/each}
		{#each sidebarDates as f (f)}
			{@render dates(f)}
		{/each}

		<label class="field">
			Search within results
			<input
				id={inputId('q')}
				type="search"
				bind:value={form.q}
				maxlength={256}
				aria-invalid={errors.q !== undefined}
				aria-describedby={errors.q === undefined ? undefined : errorId('q')}
			/>
		</label>
		{@render error('q')}

		<div class="field">
			<label for={inputId('language')}>Language</label>
			<input
				id={inputId('language')}
				type="text"
				bind:value={form.language}
				maxlength={maxLanguageRunes}
				aria-invalid={errors.language !== undefined}
				aria-describedby={errors.language === undefined ? `${uid}-language-hint` : errorId('language')}
			/>
			<span id="{uid}-language-hint" class="hint">As AO3 names it, such as English</span>
		</div>
		{@render error('language')}

		<details bind:open={more}>
			<summary>More filters</summary>
			{#each moreCounts as f (f)}
				{@render counts(f)}
			{/each}
			{#each moreDates as f (f)}
				{@render dates(f)}
			{/each}
			<fieldset>
				<legend>Status on AO3</legend>
				{#each workStatuses as s (s)}
					<label><input type="checkbox" value={s} bind:group={form.statuses} /> {statusLabels[s]}</label>
				{/each}
			</fieldset>
		</details>

		<div class="actions">
			<button type="submit">Sort and filter</button>
			{#if filtered}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the current URL's path, already resolved -->
				<a href={workQueryHref(page.url, {})}>Clear filters</a>
			{/if}
		</div>
	</form>
</div>

{#snippet error(key: ErrorKey)}
	{#if errors[key] !== undefined}
		<p id={errorId(key)} class="error" role="alert">{errors[key]}</p>
	{/if}
{/snippet}

<!-- A range: From and To, each open when empty. -->
{#snippet counts(f: CountField)}
	<fieldset class="range" aria-describedby={errors[f] === undefined ? undefined : errorId(f)}>
		<legend>{countLabels[f]}</legend>
		<label for={inputId(f)}>From</label>
		<input
			id={inputId(f)}
			type="number"
			min="0"
			max={maxCount}
			step="1"
			inputmode="numeric"
			bind:value={form.counts[f].min}
			aria-invalid={errors[f] !== undefined}
		/>
		<label for="{inputId(f)}-max">To</label>
		<input
			id="{inputId(f)}-max"
			type="number"
			min="0"
			max={maxCount}
			step="1"
			inputmode="numeric"
			bind:value={form.counts[f].max}
			aria-invalid={errors[f] !== undefined}
		/>
	</fieldset>
	{@render error(f)}
{/snippet}

{#snippet dates(f: DateField)}
	<fieldset class="range" aria-describedby={errors[f] === undefined ? undefined : errorId(f)}>
		<legend>{dateLabels[f]}</legend>
		<label for={inputId(f)}>From</label>
		<input id={inputId(f)} type="date" bind:value={form.dates[f].from} aria-invalid={errors[f] !== undefined} />
		<label for="{inputId(f)}-to">To</label>
		<input id="{inputId(f)}-to" type="date" bind:value={form.dates[f].to} aria-invalid={errors[f] !== undefined} />
	</fieldset>
	{@render error(f)}
{/snippet}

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
	input[type='search'],
	input[type='text'] {
		font-weight: normal;
	}

	.hint {
		color: var(--color-muted);
		font-size: 0.875rem;
		font-weight: normal;
	}

	/* From and To on rows of their own: the sidebar is too narrow for two date inputs. */
	.range {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: var(--space-1) var(--space-2);
		align-items: center;
	}

	.range input {
		box-sizing: border-box;
		width: 100%;
	}

	details {
		margin-bottom: var(--space-3);
	}

	summary {
		margin-bottom: var(--space-2);
		font-weight: bold;
		cursor: pointer;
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

	.range legend {
		/* A legend isn't a grid item; float takes it out of the box's top border. */
		float: left;
		grid-column: 1 / -1;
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
