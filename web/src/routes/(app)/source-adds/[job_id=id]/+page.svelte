<!--
	Where a queued source add stands (docs/part4-ui.md stage 16b, "Mirror flow"): the daemon
	fetches the listing's first page and creates the source. The page checks every 3 seconds while
	it is visible, stopping once the add is done, failed or cancelled; a reload starts over from
	the URL. Once done it links the source and shows what mirroring it will take; a source left
	waiting for confirmation shows the CLI command that starts it.
-->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';

	import { getSourceAdd, type SourceAdd } from '#lib/api/api.gen.ts';
	import { describeFailure, unreachable } from '#lib/auth/messages.ts';
	import { addFinished } from '#lib/ops/add.ts';
	import { bytesText, durationText, jobErrorText, sourceStateLabels, sourceTitle } from '#lib/ops/format.ts';

	import type { PageProps } from './$types';

	// The `id` matcher (src/params.ts) hands over the job ID as a number.
	let { params }: PageProps = $props();

	/** How often a pending add is checked, while the page is visible. */
	const every = 3000;

	type Loaded = { kind: 'loading' } | { kind: 'ready'; add: SourceAdd } | { kind: 'failed'; text: string };
	let add = $state<Loaded>({ kind: 'loading' });
	/** A check that failed after the add was shown; the page keeps checking. */
	let trouble = $state('');
	/** Counts loads, so only the latest one's answers are shown and its timer runs. */
	let latest = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	/** A check came due while the page was hidden: it runs when the page shows again. */
	let due = false;

	const id = $derived(params.job_id);
	const already = $derived(page.url.searchParams.get('already') === '1');

	/** Checks again in a moment, or, if the page is hidden then, once it shows. */
	function later(mine: number): void {
		timer = setTimeout(() => {
			if (mine !== latest) {
				return;
			}
			if (document.visibilityState === 'visible') {
				void check(mine);
			} else {
				due = true;
			}
		}, every);
	}

	async function check(mine: number): Promise<void> {
		try {
			const res = await getSourceAdd(id);
			if (mine !== latest) {
				return; // the user has gone on to another add
			}
			if (res.status === 200) {
				add = { kind: 'ready', add: res.data };
				trouble = '';
				if (!addFinished(res.data.state)) {
					later(mine);
				}
				return;
			}
			if (res.status === 401) {
				return; // onSessionLost is taking the user to log in
			}
			if (res.status === 404) {
				add = { kind: 'failed', text: 'The mirror has no such source add.' };
				return;
			}
			retry(mine, describeFailure(res, '').text);
		} catch {
			if (mine === latest) {
				retry(mine, unreachable);
			}
		}
	}

	/** A check failed: say so, and keep checking (the add itself may be fine). */
	function retry(mine: number, text: string): void {
		if (add.kind === 'ready') {
			trouble = text;
		} else {
			add = { kind: 'failed', text };
		}
		later(mine);
	}

	$effect(() => {
		// A new add (check reads `id` before its first await): start over.
		const mine = ++latest;
		add = { kind: 'loading' };
		trouble = '';
		due = false;
		void check(mine);
		const shown = (): void => {
			if (document.visibilityState === 'visible' && due && mine === latest) {
				due = false;
				void check(mine);
			}
		};
		document.addEventListener('visibilitychange', shown);
		return () => {
			latest++;
			clearTimeout(timer);
			document.removeEventListener('visibilitychange', shown);
		};
	});
</script>

<svelte:head>
	<title>Adding a source · ao3mirror</title>
</svelte:head>

<div class="add">
	<h1>Adding a source</h1>
	<p class="muted">
		Source add <a href={resolve('/(app)/jobs/[id=id]', { id })}>job {id}</a>
	</p>

	{#if already}
		<p class="notice" role="status">
			The same source was already being added: this is that add, and the options you just chose were not used.
		</p>
	{/if}

	{#if add.kind === 'loading'}
		<p class="muted" aria-live="polite">Loading…</p>
	{:else if add.kind === 'failed'}
		<p class="error" role="alert">{add.text}</p>
	{:else}
		{const a = $derived(add.add)}
		<div aria-live="polite">
			{#if a.state === 'queued' || a.state === 'running'}
				<p>
					{#if a.state === 'running'}
						Fetching the listing's first page from AO3…
					{:else if a.last_error_code !== undefined}
						The last try failed ({jobErrorText(a.last_error_code, a.last_error_detail)}). The mirror will try again.
					{:else}
						Waiting for the mirror's daemon to fetch the listing's first page.
					{/if}
				</p>
				<p class="muted">
					This page checks every few seconds. Nothing happens unless the daemon is running: see
					<a href={resolve('/(app)/status')}>Status</a>.
				</p>
			{:else if a.state === 'failed' && a.existing_source_id !== undefined}
				<p>
					That is already a source:
					<a href={resolve('/(app)/sources/[id=id]', { id: a.existing_source_id })}>source {a.existing_source_id}</a>.
				</p>
			{:else if a.state === 'failed'}
				<p class="error" role="alert">
					The source couldn't be added: {jobErrorText(a.last_error_code, a.last_error_detail) || 'no reason recorded'}.
				</p>
			{:else if a.state === 'cancelled'}
				<p>This add was cancelled.</p>
			{:else if a.result !== undefined}
				{const s = $derived(a.result.source)}
				{const est = $derived(a.result.estimate)}
				<p>
					Added <a href={resolve('/(app)/sources/[id=id]', { id: s.id })}>{sourceTitle(s)}</a>.
				</p>
				{#if s.state === 'pending_confirm'}
					<p class="notice" role="status">
						This source is waiting for confirmation: it lists {est.total.toLocaleString()} works, about
						{est.requests.toLocaleString()} AO3 requests. To start it, run
						<code>ao3mirror source confirm {s.id}</code>.
					</p>
				{/if}
				<dl class="fields">
					<dt>State</dt>
					<dd>{sourceStateLabels[s.state]}</dd>
					<dt>Works on AO3</dt>
					<dd>{est.total.toLocaleString()}</dd>
					<dt>Listed so far</dt>
					<dd>{a.result.blurbs.toLocaleString()} from the first page</dd>
					<dt>Listing pages</dt>
					<dd>
						{est.pages.toLocaleString()}{#if est.windowed}, walked in date ranges (over AO3's 100,000 results){/if}
					</dd>
					<dt>AO3 requests</dt>
					<dd>
						About {est.requests.toLocaleString()}: {est.listing_requests.toLocaleString()} more listing pages and
						{est.work_fetches.toLocaleString()} works
					</dd>
					<dt>Time</dt>
					<dd>About {durationText(est.duration)}</dd>
					<dt>Disk</dt>
					<dd>About {bytesText(est.disk_bytes)}</dd>
				</dl>
			{/if}
		</div>
		{#if trouble !== ''}
			<p class="error" role="alert">{trouble} The page keeps checking.</p>
		{/if}
	{/if}
</div>

<style>
	.add {
		max-width: 40rem;
		margin: 0 auto;
	}

	.notice {
		padding: var(--space-2) var(--space-3);
		border-inline-start: 4px solid var(--color-accent);
		background: var(--color-highlight);
	}

	.muted {
		color: var(--color-muted);
	}

	.error {
		color: var(--color-accent);
	}
</style>
