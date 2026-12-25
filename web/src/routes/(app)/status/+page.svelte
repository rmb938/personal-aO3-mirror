<!--
	The status page (docs/part4-ui.md stage 15a): the scraper daemon and its pacer, what the
	mirror holds, the job queue, AO3 requests, sources by state, partial series and the latest
	failures, as `ao3mirror status` prints them. Read-only: the daemon is run and steered from the
	CLI.
-->
<script lang="ts">
	import { resolve } from '$app/paths';

	import { type DaemonPhase, getStatus, type JobKind, JobState, type Status } from '#lib/api/api.gen.ts';
	import { describeFailure, unreachable } from '#lib/auth/messages.ts';
	import { jobStates, jobsHref } from '#lib/ops/jobs.ts';
	import {
		bytesText,
		countsText,
		durationText,
		jobKindLabels,
		jobStateLabels,
		partialSeriesText,
		queueRows,
		requestsTodayText,
		sourceStateLabels
	} from '#lib/ops/format.ts';
	import JobTable from '#lib/ops/JobTable.svelte';
	import When from '#lib/ops/When.svelte';

	type State = { kind: 'loading' } | { kind: 'ready'; status: Status } | { kind: 'failed'; text: string };
	let state = $state<State>({ kind: 'loading' });

	const phases: Record<DaemonPhase, string> = {
		idle: 'Idle: nothing to run yet',
		running: 'Running a job',
		between: 'Between jobs',
		stopped: 'Stopped'
	};

	const jobsPath = resolve('/(app)/jobs');

	/** A queue count's link, read out whole: "2 queued backfill jobs". */
	function queueCountLabel(count: number, state: JobState, kind: JobKind): string {
		const job = count === 1 ? 'job' : 'jobs';
		return `${count.toLocaleString()} ${jobStateLabels[state].toLowerCase()} ${jobKindLabels[kind].toLowerCase()} ${job}`;
	}

	async function load(): Promise<void> {
		state = { kind: 'loading' };
		try {
			const res = await getStatus();
			if (res.status === 200) {
				state = { kind: 'ready', status: res.data };
			} else if (res.status !== 401) {
				// A 401 fired onSessionLost: the layout is on its way to the login page.
				state = { kind: 'failed', text: describeFailure(res, '').text };
			}
		} catch {
			state = { kind: 'failed', text: unreachable };
		}
	}

	$effect(() => {
		void load();
	});
</script>

<svelte:head>
	<title>Status · ao3mirror</title>
</svelte:head>

<div class="status">
	<header class="title">
		<h1>Status</h1>
		{#if state.kind === 'ready'}
			<button type="button" onclick={load}>Reload</button>
		{/if}
	</header>
	{#if state.kind === 'loading'}
		<p class="muted" aria-live="polite">Loading…</p>
	{:else if state.kind === 'failed'}
		<p class="error" role="alert">{state.text}</p>
		<button type="button" onclick={load}>Try again</button>
	{:else}
		{const s = $derived(state.status)}
		{const d = $derived(s.daemon)}
		{const p = $derived(d.pacer)}
		<section aria-labelledby="daemon">
			<h2 id="daemon">Daemon</h2>
			{#if d.heartbeat_at === undefined}
				<p>The daemon has never run. Start it with <code>ao3mirror run</code>.</p>
			{:else}
				<p class="state">{d.running ? 'Running' : 'Not running'}</p>
				<dl class="fields">
					<dt>Last heartbeat</dt>
					<dd><When at={d.heartbeat_at} full /></dd>
					{#if d.pid !== undefined}
						<dt>Process ID</dt>
						<dd>{d.pid}</dd>
					{/if}
					{#if d.phase !== undefined}
						<dt>Phase</dt>
						<dd>{phases[d.phase]}</dd>
					{/if}
					{#if d.current_job !== undefined}
						<dt>Current job</dt>
						<dd><a href={resolve('/(app)/jobs/[id=id]', { id: d.current_job })}>Job {d.current_job}</a></dd>
					{/if}
					{#if d.running && d.waiting_until_at !== undefined}
						<dt>Next request slot</dt>
						<dd><When at={d.waiting_until_at} full /></dd>
					{/if}
					<dt>Request interval</dt>
					<dd>
						{durationText(p.interval)}{#if p.slow_factor !== 1}, slowed ×{p.slow_factor.toFixed(2)}{/if}
					</dd>
					<dt>Failures in a row</dt>
					<dd>{p.consec_fails}</dd>
					<dt>Circuit breaker</dt>
					<dd>{p.breaker_open ? 'Open: requests are paused' : 'Closed'}</dd>
					{#if p.backoff_until_at !== undefined}
						<dt>Backing off until</dt>
						<dd><When at={p.backoff_until_at} full /></dd>
					{/if}
					<dt>Requests today</dt>
					<dd>{requestsTodayText(p)}</dd>
				</dl>
			{/if}
		</section>

		<section aria-labelledby="mirror">
			<h2 id="mirror">The mirror</h2>
			<dl class="fields">
				<dt>Works by status</dt>
				<dd>{countsText(s.works.by_status, (c) => c.status)}</dd>
				<dt>Works mirrored</dt>
				<dd>{s.works.fetched.toLocaleString()}</dd>
				<dt>Works awaiting their first fetch</dt>
				<dd>{s.works.never_fetched.toLocaleString()}</dd>
				{#if s.works.parse_failures > 0}
					<dt>Parse failures</dt>
					<dd>
						{s.works.parse_failures.toLocaleString()}
						<span class="muted">(their pages are kept; run <code>ao3mirror reparse</code> after a parser fix)</span>
					</dd>
				{/if}
				<dt>Tags</dt>
				<dd>{s.tags.toLocaleString()}</dd>
				<dt>Creators</dt>
				<dd>{s.creators.toLocaleString()}</dd>
				<dt>Series</dt>
				<dd>{s.series.toLocaleString()}</dd>
				<dt>Stored AO3 pages</dt>
				<dd>
					{s.raw_pages.count.toLocaleString()} ({bytesText(s.raw_pages.zstd_bytes)} stored, {bytesText(
						s.raw_pages.bytes
					)} uncompressed)
				</dd>
				<dt>Images</dt>
				<dd>
					{countsText(s.images.by_status, (c) => c.status)}
					{#if s.images.by_status.length > 0}({bytesText(s.images.bytes)} stored){/if}
				</dd>
				<dt>Tag info</dt>
				<dd>
					{#if s.tag_info.types.length === 0}
						Off
					{:else}
						{s.tag_info.fetched.toLocaleString()} of {s.tag_info.total.toLocaleString()} fetched, {s.tag_info.due.toLocaleString()}
						due ({s.tag_info.types.join(', ')} tags)
					{/if}
				</dd>
			</dl>
		</section>

		<section aria-labelledby="queue">
			<h2 id="queue">Job queue</h2>
			{#if s.jobs.length === 0}
				<p class="muted">There are no jobs.</p>
			{:else}
				<div class="table-scroll">
					<table class="data" aria-labelledby="queue">
						<thead>
							<tr>
								<th scope="col">Kind</th>
								{#each jobStates as js (js)}
									<th scope="col" class="number">{jobStateLabels[js]}</th>
								{/each}
							</tr>
						</thead>
						<tbody>
							{#each queueRows(s.jobs) as row (row.kind)}
								<tr>
									<th scope="row">{jobKindLabels[row.kind]}</th>
									{#each jobStates as js (js)}
										<td class="number">
											{#if row.counts[js] === 0}
												0
											{:else}
												<!-- eslint-disable svelte/no-navigation-without-resolve -- jobsPath is resolved -->
												<a
													href={jobsHref(jobsPath, { kind: row.kind, state: js })}
													aria-label={queueCountLabel(row.counts[js], js, row.kind)}
												>
													{row.counts[js].toLocaleString()}
												</a>
												<!-- eslint-enable svelte/no-navigation-without-resolve -->
											{/if}
										</td>
									{/each}
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- jobsPath is resolved -->
			<p><a href={jobsHref(jobsPath, {})}>All jobs</a></p>
		</section>

		<section aria-labelledby="requests">
			<h2 id="requests">AO3 requests</h2>
			<dl class="fields">
				<dt>Last hour</dt>
				<dd>{s.requests.last_1h.toLocaleString()}</dd>
				<dt>Last 24 hours</dt>
				<dd>{s.requests.last_24h.toLocaleString()}</dd>
				<dt>Last 24 hours by outcome</dt>
				<dd>{countsText(s.requests.by_class_24h, (c) => c.class)}</dd>
			</dl>
		</section>

		<section aria-labelledby="sources">
			<h2 id="sources">Sources</h2>
			<p>
				{countsText(
					s.sources,
					(c) => sourceStateLabels[c.state].toLowerCase(),
					(v) => v
				)}.
				<a href={resolve('/(app)/sources')}>All sources</a>
			</p>
		</section>

		{#if s.partial_series.length > 0}
			<section aria-labelledby="partial">
				<h2 id="partial">Partial series</h2>
				<p class="muted">Series with works mirrored that aren't sources. Add one as a source to mirror all of it.</p>
				<ul>
					{#each s.partial_series as ps (ps.id)}
						<li>
							<a href={resolve('/(app)/series/[id=id]', { id: ps.id })}>Series {ps.id}</a>: {partialSeriesText(ps)}
						</li>
					{/each}
				</ul>
			</section>
		{/if}

		<section aria-labelledby="request-errors">
			<h2 id="request-errors">Recent request errors</h2>
			{#if s.request_errors.length === 0}
				<p class="muted">None.</p>
			{:else}
				<div class="table-scroll">
					<table class="data" aria-labelledby="request-errors">
						<thead>
							<tr>
								<th scope="col">When</th>
								<th scope="col" class="number">HTTP</th>
								<th scope="col">Outcome</th>
								<th scope="col">Kind</th>
								<th scope="col">Path</th>
								<th scope="col">Reason</th>
								<th scope="col">Job</th>
							</tr>
						</thead>
						<tbody>
							{#each s.request_errors as r, i (i)}
								<tr>
									<td><When at={r.requested_at} /></td>
									<td class="number">{r.status === 0 ? 'none' : r.status}</td>
									<td>{r.class.replaceAll('_', ' ')}</td>
									<td>{r.kind}</td>
									<td class="wrap">{r.path}</td>
									<td class="wrap">{r.reason}</td>
									<td class="number">
										{#if r.job_id !== undefined}
											<a href={resolve('/(app)/jobs/[id=id]', { id: r.job_id })}>{r.job_id}</a>
										{/if}
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
		</section>

		<section aria-labelledby="failed-jobs">
			<h2 id="failed-jobs">Recent failed jobs</h2>
			{#if s.failed_jobs.length === 0}
				<p class="muted">None.</p>
			{:else}
				<JobTable jobs={s.failed_jobs} label="Recent failed jobs" />
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- jobsPath is resolved -->
				<p><a href={jobsHref(jobsPath, { state: JobState.failed })}>All failed jobs</a></p>
			{/if}
		</section>
	{/if}
</div>

<style>
	.status {
		max-width: var(--list-page-width);
		margin: 0 auto;
	}

	.title {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		align-items: baseline;
		justify-content: space-between;
	}

	.state {
		font-weight: bold;
	}

	h2 {
		font-size: 1.125rem;
		margin-top: var(--space-4);
	}

	.wrap {
		overflow-wrap: anywhere;
		min-width: 10rem;
	}

	.muted {
		color: var(--color-muted);
	}

	.error {
		color: var(--color-accent);
	}
</style>
