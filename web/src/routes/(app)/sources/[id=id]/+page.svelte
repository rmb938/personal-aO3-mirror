<!--
	One source (docs/part4-ui.md stage 15a): every field `ao3mirror source show` prints, how far
	its works are mirrored, where its backfill stands, its last error and its most recent jobs.
	Read-only: a source waiting for confirmation shows the CLI command that starts it.
-->
<script lang="ts">
	import { resolve } from '$app/paths';

	import { getSource, type JobList, listJobs, type Source } from '#lib/api/api.gen.ts';
	import { describeFailure, unreachable } from '#lib/auth/messages.ts';
	import {
		backfillText,
		durationText,
		mirroredText,
		orderText,
		sourceKindLabels,
		sourceStateLabels,
		sourceTitle
	} from '#lib/ops/format.ts';
	import { jobsHref } from '#lib/ops/jobs.ts';
	import JobTable from '#lib/ops/JobTable.svelte';
	import When from '#lib/ops/When.svelte';

	import type { PageProps } from './$types';

	// The `id` matcher (src/params.ts) hands over the source ID as a number.
	let { params }: PageProps = $props();

	/** How many of the source's jobs show, newest first. */
	const recentJobs = 20;

	type Loaded<T> = { kind: 'loading' } | { kind: 'ready'; value: T } | { kind: 'failed'; text: string };
	let source = $state<Loaded<Source>>({ kind: 'loading' });
	let jobs = $state<Loaded<JobList>>({ kind: 'loading' });
	/** Counts loads, so only the latest one's answers are shown. */
	let latest = 0;

	const id = $derived(params.id);
	const title = $derived(source.kind === 'ready' ? sourceTitle(source.value) : 'Source');

	/** A failed answer's text, or undefined for a 401 (onSessionLost is taking the user to log in). */
	function failure(res: Parameters<typeof describeFailure>[0]): string | undefined {
		return res.status === 401 ? undefined : describeFailure(res, '').text;
	}

	async function loadSource(want: number, mine: number): Promise<void> {
		try {
			const res = await getSource(want);
			if (mine !== latest) {
				return; // the user has gone on to another source
			}
			if (res.status === 200) {
				source = { kind: 'ready', value: res.data };
			} else if (res.status === 404) {
				source = { kind: 'failed', text: 'The mirror has no such source.' };
			} else {
				const text = failure(res);
				if (text !== undefined) {
					source = { kind: 'failed', text };
				}
			}
		} catch {
			if (mine === latest) {
				source = { kind: 'failed', text: unreachable };
			}
		}
	}

	async function loadJobs(want: number, mine: number): Promise<void> {
		try {
			const res = await listJobs({ source_id: want, per_page: recentJobs });
			if (mine !== latest) {
				return;
			}
			if (res.status === 200) {
				jobs = { kind: 'ready', value: res.data };
			} else {
				const text = failure(res);
				if (text !== undefined) {
					jobs = { kind: 'failed', text };
				}
			}
		} catch {
			if (mine === latest) {
				jobs = { kind: 'failed', text: unreachable };
			}
		}
	}

	$effect(() => {
		const mine = ++latest;
		source = { kind: 'loading' };
		jobs = { kind: 'loading' };
		void loadSource(id, mine);
		void loadJobs(id, mine);
	});
</script>

<svelte:head>
	<title>{title} · ao3mirror</title>
</svelte:head>

<div class="source">
	{#if source.kind === 'loading'}
		<p class="muted" aria-live="polite">Loading…</p>
	{:else if source.kind === 'failed'}
		<p class="error" role="alert">{source.text}</p>
	{:else}
		{const s = $derived(source.value)}
		{const backfill = $derived(backfillText(s.backfill))}
		<h1>{title}</h1>
		<p class="muted">Source {s.id}</p>

		{#if s.state === 'pending_confirm'}
			<p class="notice" role="status">
				This source is waiting for confirmation: it lists {s.total_works?.toLocaleString() ?? 'an unknown number of'} works,
				about {s.est_requests?.toLocaleString() ?? 'an unknown number of'} AO3 requests. To start it, run
				<code>ao3mirror source confirm {s.id}</code>.
			</p>
		{/if}

		<dl class="fields">
			<dt>State</dt>
			<dd>{sourceStateLabels[s.state]}</dd>
			<dt>Kind</dt>
			<dd>{sourceKindLabels[s.kind]}</dd>
			<dt>Target</dt>
			<dd>
				{#if s.kind === 'work' && s.target_id !== undefined}
					<a href={resolve('/(app)/works/[id=id]', { id: s.target_id })}>Work {s.target_id}</a>
				{:else if s.kind === 'series' && s.target_id !== undefined}
					<a href={resolve('/(app)/series/[id=id]', { id: s.target_id })}>Series {s.target_id}</a>
				{:else}
					{s.target}
				{/if}
			</dd>
			<dt>Filters</dt>
			<dd>
				{#if s.filters.length === 0}
					None
				{:else}
					<ul class="plain">
						{#each s.filters as f (f.name)}
							<li><code>{f.name}</code>: {f.values.join(', ')}</li>
						{/each}
					</ul>
				{/if}
			</dd>
			<dt>AO3 path</dt>
			<dd><code>{s.path}</code></dd>
			<dt>Works</dt>
			<dd>
				{mirroredText(s)}; {s.member_works.toLocaleString()} listed so far
				{#if s.total_works !== null && s.total_works > 0}
					<progress max={s.total_works} value={Math.min(s.fetched_works, s.total_works)} aria-label="Works mirrored"
					></progress>
				{/if}
			</dd>
			<dt>Estimated requests</dt>
			<dd>{s.est_requests === null ? 'Not known yet' : s.est_requests.toLocaleString()}</dd>
			<dt>Backfill</dt>
			<dd>{backfill.length === 0 ? 'None' : backfill.join('; ')}</dd>
			{#if s.order !== undefined}
				<dt>Backfill order</dt>
				<dd>{orderText(s.order)}</dd>
			{/if}
			<dt>Polls every</dt>
			<dd>{durationText(s.poll_interval)}</dd>
			<dt>Priority</dt>
			<dd>{s.priority}</dd>
			<dt>Last poll</dt>
			<dd><When at={s.last_poll_at} full /></dd>
			<dt>Next poll</dt>
			<dd><When at={s.next_poll_at} full none="None planned" /></dd>
			<dt>Last full scan</dt>
			<dd><When at={s.last_full_scan_at} full /></dd>
			<dt>Backfill done</dt>
			<dd><When at={s.backfill_done_at} full none="Not yet" /></dd>
			<dt>Added</dt>
			<dd><When at={s.created_at} full none="" /></dd>
			<dt>Last error</dt>
			<dd>{s.last_error ?? 'None'}</dd>
		</dl>

		<section aria-labelledby="jobs">
			<h2 id="jobs">Recent jobs</h2>
			{#if jobs.kind === 'loading'}
				<p class="muted" aria-live="polite">Loading…</p>
			{:else if jobs.kind === 'failed'}
				<p class="error" role="alert">{jobs.text}</p>
			{:else if jobs.value.total === 0}
				<p class="muted">This source has no jobs.</p>
			{:else}
				{#if jobs.value.total > jobs.value.items.length}
					<p>
						The {jobs.value.items.length} most recent of {jobs.value.total.toLocaleString()} jobs.
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the path is resolved -->
						<a href={jobsHref(resolve('/(app)/jobs'), { source_id: s.id })}>All its jobs</a>
					</p>
				{/if}
				<JobTable jobs={jobs.value.items} label="Recent jobs" showSource={false} />
			{/if}
		</section>
	{/if}
</div>

<style>
	.source {
		max-width: var(--list-page-width);
		margin: 0 auto;
	}

	h1 {
		margin-bottom: 0;
		overflow-wrap: anywhere;
	}

	h2 {
		font-size: 1.125rem;
		margin-top: var(--space-4);
	}

	.notice {
		padding: var(--space-2) var(--space-3);
		border-inline-start: 4px solid var(--color-accent);
		background: var(--color-highlight);
	}

	.plain {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	progress {
		display: block;
		width: min(100%, 20rem);
	}

	.muted {
		color: var(--color-muted);
	}

	.error {
		color: var(--color-accent);
	}
</style>
