<!--
	One job (docs/part4-ui.md stage 15b): every field GET /jobs/{id} gives, its target and source
	linked where the mirror has a page for them. Read-only: jobs are cancelled from the CLI.
-->
<script lang="ts">
	import { resolve } from '$app/paths';

	import { getJob, getSource, type Job, JobKind, JobState } from '#lib/api/api.gen.ts';
	import { describeFailure, unreachable } from '#lib/auth/messages.ts';
	import { jobErrorText, jobKindLabels, jobStateLabels, jobTargetText, sourceTitle } from '#lib/ops/format.ts';
	import { jobsHref } from '#lib/ops/jobs.ts';
	import When from '#lib/ops/When.svelte';

	import type { PageProps } from './$types';

	// The `id` matcher (src/params.ts) hands over the job ID as a number.
	let { params }: PageProps = $props();

	type Loaded = { kind: 'loading' } | { kind: 'ready'; job: Job } | { kind: 'failed'; text: string };
	let job = $state<Loaded>({ kind: 'loading' });
	/** The job's source's title, once loaded (the job's own load shows any failure). */
	let sourceName: string | undefined = $state();
	/** Counts loads, so only the latest one's answers are shown. */
	let latest = 0;

	const id = $derived(params.id);

	async function loadSource(want: number, mine: number): Promise<void> {
		try {
			const res = await getSource(want);
			if (mine === latest && res.status === 200) {
				sourceName = sourceTitle(res.data);
			}
		} catch {
			// The link still names the source by its ID.
		}
	}

	async function load(want: number, mine: number): Promise<void> {
		try {
			const res = await getJob(want);
			if (mine !== latest) {
				return; // the user has gone on to another job
			}
			if (res.status === 200) {
				job = { kind: 'ready', job: res.data };
				if (res.data.source_id !== undefined) {
					void loadSource(res.data.source_id, mine);
				}
			} else if (res.status === 404) {
				job = { kind: 'failed', text: 'The mirror has no such job.' };
			} else if (res.status !== 401) {
				// A 401 fired onSessionLost: the layout is on its way to the login page.
				job = { kind: 'failed', text: describeFailure(res, '').text };
			}
		} catch {
			if (mine === latest) {
				job = { kind: 'failed', text: unreachable };
			}
		}
	}

	$effect(() => {
		const mine = ++latest;
		job = { kind: 'loading' };
		sourceName = undefined;
		void load(id, mine);
	});
</script>

<svelte:head>
	<title>Job {id} · ao3mirror</title>
</svelte:head>

<div class="job">
	{#if job.kind === 'loading'}
		<p class="muted" aria-live="polite">Loading…</p>
	{:else if job.kind === 'failed'}
		<p class="error" role="alert">{job.text}</p>
	{:else}
		{const j = $derived(job.job)}
		{const error = $derived(jobErrorText(j.last_error_code, j.last_error_detail))}
		<h1>Job {j.id}</h1>
		<p class="muted">{jobKindLabels[j.kind]}, {jobTargetText(j)}</p>

		<dl class="fields">
			<dt>State</dt>
			<dd>{jobStateLabels[j.state]}</dd>
			<dt>Kind</dt>
			<dd>{jobKindLabels[j.kind]}</dd>
			<dt>Target</dt>
			<dd>
				<!-- A work's page exists once its fetch is done; info jobs are only queued for stored tags and series. -->
				{#if j.kind === JobKind.work && j.state === JobState.done}
					<a href={resolve('/(app)/works/[id=id]', { id: j.target })}>Work {j.target}</a>
				{:else if j.kind === JobKind.tag_info}
					<a href={resolve('/(app)/tags/[id=id]', { id: j.target })}>Tag {j.target}</a>
				{:else if j.kind === JobKind.series_info}
					<a href={resolve('/(app)/series/[id=id]', { id: j.target })}>Series {j.target}</a>
				{:else}
					{jobTargetText(j)}
				{/if}
			</dd>
			<dt>Source</dt>
			<dd>
				{#if j.source_id === undefined}
					None
				{:else}
					<a href={resolve('/(app)/sources/[id=id]', { id: j.source_id })}>
						{sourceName ?? `Source ${String(j.source_id)}`}
					</a>
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the path is resolved -->
					(<a href={jobsHref(resolve('/(app)/jobs'), { source_id: j.source_id })}>its jobs</a>)
				{/if}
			</dd>
			<dt>Priority</dt>
			<dd>{j.priority} <span class="muted">(lower runs first)</span></dd>
			<dt>Attempts</dt>
			<dd>{j.attempts} of {j.max_attempts}</dd>
			{#if j.state === JobState.queued && j.not_before_at !== undefined}
				<dt>Waits until</dt>
				<dd><When at={j.not_before_at} full /></dd>
			{/if}
			<dt>Created</dt>
			<dd><When at={j.created_at} full none="" /></dd>
			<dt>Started</dt>
			<dd><When at={j.started_at} full none="Not yet" /></dd>
			<dt>Finished</dt>
			<dd><When at={j.finished_at} full none="Not yet" /></dd>
			<dt>Last error</dt>
			<dd class="wrap">{error === '' ? 'None' : error}</dd>
		</dl>
	{/if}
</div>

<style>
	.job {
		max-width: var(--list-page-width);
		margin: 0 auto;
	}

	h1 {
		margin-bottom: 0;
	}

	.wrap {
		overflow-wrap: anywhere;
	}

	.muted {
		color: var(--color-muted);
	}

	.error {
		color: var(--color-accent);
	}
</style>
