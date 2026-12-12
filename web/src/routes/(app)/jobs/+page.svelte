<!--
	The jobs (docs/part4-ui.md stage 15b): the scheduler's jobs a page at a time, newest first (the
	queued ones in queue order), filtered by state, kind and source. The filters are in the URL
	(#lib/ops/jobs.ts) and apply on submit; a link with unusable ones is rewritten without them and
	a note names them, as the search pages do. Read-only: jobs are cancelled from the CLI.
-->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';

	import { getSource, type JobKind, type JobList, JobState, listJobs } from '#lib/api/api.gen.ts';
	import { describeFailure, plural, unreachable } from '#lib/auth/messages.ts';
	import { jobKindLabels, jobStateLabels, sourceTitle } from '#lib/ops/format.ts';
	import { type JobFilter, jobFilterHref, jobKinds, jobStates, parseJobFilter } from '#lib/ops/jobs.ts';
	import JobTable from '#lib/ops/JobTable.svelte';
	import { droppedNotice, withoutParams } from '#lib/search/params.ts';
	import { parseId } from '#lib/work/meta.ts';
	import Pager from '#lib/works/Pager.svelte';
	import { currentPage, pageCount } from '#lib/works/paging.ts';

	const perPage = 50;

	interface Form {
		state: JobState | '';
		kind: JobKind | '';
		source: string;
	}

	function toForm(from: JobFilter): Form {
		return { state: from.state ?? '', kind: from.kind ?? '', source: from.source_id?.toString() ?? '' };
	}

	const uid = $props.id();
	const parsed = $derived(parseJobFilter(page.url));
	const filter = $derived(parsed.filter);
	// parseJobFilter sets only the filters the URL holds.
	const filtered = $derived(Object.keys(filter).length > 0);
	const current = $derived(currentPage(page.url));
	const here = $derived(page.url.pathname + page.url.search);

	let form = $state<Form>(toForm({}));
	let sourceError = $state('');
	let list: JobList | undefined = $state();
	let error = $state('');
	/** The filtered source's title, once loaded; undefined while loading or with no source filter. */
	let source: { id: number; title: string } | undefined = $state();
	/** Counts fetches, so only the latest one's answers are shown. */
	let latest = 0;
	/** The note that the URL held params that can't be used, and the URL it was rewritten to. */
	let dropNotice: { text: string; at: string } | undefined = $state();

	const pages = $derived(list === undefined ? 1 : pageCount(list.total, perPage));

	// Back, Forward or a link changed the URL: show what it holds.
	$effect.pre(() => {
		form = toForm(filter);
		sourceError = '';
	});

	async function fetchPage(f: JobFilter, n: number): Promise<void> {
		const mine = ++latest;
		error = '';
		try {
			const res = await listJobs({ ...f, page: n, per_page: perPage });
			if (mine !== latest) {
				return; // the user has gone on to another page or filter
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

	/** Names the filtered source; a source the mirror lacks is named by its ID (its list is empty). */
	async function fetchSource(id: number): Promise<void> {
		const mine = latest;
		let title = `Source ${String(id)}`;
		try {
			const res = await getSource(id);
			if (res.status === 200) {
				title = sourceTitle(res.data);
			} else if (res.status === 404) {
				title = `Source ${String(id)} (not in your mirror)`;
			}
		} catch {
			// The list's own fetch reports the server being unreachable.
		}
		if (mine === latest) {
			source = { id, title };
		}
	}

	$effect(() => {
		if (parsed.dropped.length > 0) {
			// Show the jobs for the URL without them, and say what was left out.
			const to = withoutParams(page.url, parsed.dropped);
			dropNotice = { text: droppedNotice(parsed.dropped), at: to };
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- the current URL's path, already resolved
			void goto(to, { replace: true, reset: false, state: page.state });
			return;
		}
		void fetchPage(filter, current);
		source = undefined;
		if (filter.source_id !== undefined) {
			void fetchSource(filter.source_id);
		}
	});

	async function submit(e: SubmitEvent): Promise<void> {
		e.preventDefault();
		const raw = form.source.trim();
		const sourceId = raw === '' ? undefined : parseId(raw);
		if (raw !== '' && sourceId === undefined) {
			sourceError = 'A source ID is a whole number from 1 up.';
			document.getElementById(`${uid}-source`)?.focus();
			return;
		}
		sourceError = '';
		const next: JobFilter = {
			state: form.state === '' ? undefined : form.state,
			kind: form.kind === '' ? undefined : form.kind,
			source_id: sourceId
		};
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- the current URL's path, already resolved
		await goto(jobFilterHref(page.url, next));
	}
</script>

<svelte:head>
	<title>Jobs · ao3mirror</title>
</svelte:head>

<div class="jobs">
	<h1>Jobs</h1>

	<form aria-label="Filter jobs" onsubmit={submit}>
		<div class="fields-row">
			<label class="field">
				State
				<select bind:value={form.state}>
					<option value="">Any</option>
					{#each jobStates as s (s)}
						<option value={s}>{jobStateLabels[s]}</option>
					{/each}
				</select>
			</label>
			<label class="field">
				Kind
				<select bind:value={form.kind}>
					<option value="">Any</option>
					{#each jobKinds as k (k)}
						<option value={k}>{jobKindLabels[k]}</option>
					{/each}
				</select>
			</label>
			<div class="field">
				<label for="{uid}-source">Source ID</label>
				<input
					id="{uid}-source"
					type="text"
					inputmode="numeric"
					size="8"
					bind:value={form.source}
					aria-invalid={sourceError !== ''}
					aria-describedby={sourceError === '' ? undefined : `${uid}-source-error`}
				/>
				{#if sourceError !== ''}
					<p id="{uid}-source-error" class="error small" role="alert">{sourceError}</p>
				{/if}
			</div>
		</div>
		<div class="actions">
			<button type="submit">Filter jobs</button>
			{#if filtered}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the current URL's path, already resolved -->
				<a href={jobFilterHref(page.url, {})}>Clear filters</a>
			{/if}
		</div>
	</form>

	{#if filter.source_id !== undefined}
		<p>
			Jobs of
			{#if source === undefined}
				source {filter.source_id}
			{:else}
				<a href={resolve('/(app)/sources/[id=id]', { id: source.id })}>{source.title}</a>
			{/if}
		</p>
	{/if}

	<div aria-busy={list === undefined && error === ''}>
		{#if dropNotice?.at === here}
			<p class="notice" role="status">{dropNotice.text}</p>
		{/if}
		{#if error !== ''}
			<p class="error" role="alert">{error}</p>
		{:else if list === undefined}
			<p class="muted" aria-live="polite">Loading…</p>
		{:else if list.total === 0}
			<p class="muted">{filtered ? 'No jobs match these filters.' : 'There are no jobs yet.'}</p>
		{:else}
			<p>
				{plural(list.total, 'job')}{#if pages > 1}, page {list.page} of {pages}{/if}.
				<span class="muted">
					{filter.state === JobState.queued ? 'In queue order: the next to run first.' : 'Newest first.'}
				</span>
			</p>
			<JobTable jobs={list.items} label="Jobs" showSource={filter.source_id === undefined} />
			<Pager {current} {pages} previous="Previous" next="Next" />
		{/if}
	</div>
</div>

<style>
	.jobs {
		max-width: var(--list-page-width);
		margin: 0 auto;
	}

	form {
		margin-bottom: var(--space-4);
		padding: var(--space-3);
		border: 1px solid var(--color-muted);
		border-radius: var(--space-1);
	}

	.fields-row {
		display: flex;
		flex-wrap: wrap;
		gap: 0 var(--space-3);
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
		margin-bottom: var(--space-3);
		font-weight: bold;
	}

	select,
	input {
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

	.error {
		color: var(--color-accent);
	}

	.small {
		margin: 0;
		font-size: 0.875rem;
		font-weight: normal;
	}

	.notice {
		padding: var(--space-2) var(--space-3);
		border-inline-start: 4px solid var(--color-accent);
		background: color-mix(in srgb, var(--color-accent) 8%, transparent);
	}
</style>
