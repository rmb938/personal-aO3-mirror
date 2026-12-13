<!--
	Add a source (docs/part4-ui.md stage 16b, "Mirror flow"): an AO3 URL, plus the backfill order,
	priority and poll interval under More options. `?url=` fills the URL in (the "Mirror this on
	AO3" links). A single work is added at once and opens its page (or, before it is mirrored, its
	source's); a listing is queued for the daemon and opens /source-adds/[job_id]; a source that
	already exists is linked. The UI's one write to the scraper (docs/part4-ui.md, "Source
	management"). Below it, the "Open an AO3 link" box (stage 16d) opens what is already mirrored.
-->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';

	import { addSource } from '#lib/api/api.gen.ts';
	import { describeFailure, unreachable } from '#lib/auth/messages.ts';
	import { tick } from 'svelte';

	import {
		type AddField,
		type AddForm,
		addRequest,
		fieldErrors,
		formErrors,
		locationSourceId,
		orders
	} from '#lib/ops/add.ts';
	import { orderText } from '#lib/ops/format.ts';
	import OpenLink from '#lib/ops/OpenLink.svelte';

	const uid = $props.id();
	const prefill = $derived(page.url.searchParams.get('url') ?? '');

	let form = $state<AddForm>({ url: '', order: '', priority: null, poll: '' });
	let errors = $state<Partial<Record<AddField, string>>>({});
	let error = $state('');
	/** The source that already exists, when the API said so (undefined: none, or not known). */
	let existing = $state<{ id: number | undefined } | undefined>();
	let sending = $state(false);
	let more = $state(false);

	// A link (or Back) changed `?url=`: start over from what it holds.
	$effect.pre(() => {
		form = { url: prefill, order: '', priority: null, poll: '' };
		errors = {};
		error = '';
		existing = undefined;
	});

	function errorId(field: AddField): string | undefined {
		return errors[field] === undefined ? undefined : `${uid}-${field}-error`;
	}

	/** Shows each field's error under its input (opening More options for one there) and focuses the first. */
	async function showErrors(found: Partial<Record<AddField, string>>): Promise<void> {
		errors = found;
		if (found.order !== undefined || found.priority !== undefined || found.poll_interval !== undefined) {
			more = true;
		}
		const first = (['url', 'order', 'priority', 'poll_interval'] as const).find((f) => found[f] !== undefined);
		if (first !== undefined) {
			await tick(); // the disclosure opens and the messages render
			document.getElementById(`${uid}-${first}`)?.focus();
		}
	}

	async function submit(e: SubmitEvent): Promise<void> {
		e.preventDefault();
		if (sending) {
			return;
		}
		error = '';
		existing = undefined;
		const refused = formErrors(form);
		if (Object.keys(refused).length > 0) {
			await showErrors(refused);
			return;
		}
		errors = {};
		sending = true;
		try {
			const res = await addSource(addRequest(form));
			if (res.status === 201) {
				const s = res.data.source;
				// The work's page once it is mirrored; until then its source shows how it stands.
				if (s.target_id !== undefined && s.fetched_works > 0) {
					await goto(resolve('/(app)/works/[id=id]', { id: s.target_id }));
				} else {
					await goto(resolve('/(app)/sources/[id=id]', { id: s.id }));
				}
			} else if (res.status === 202) {
				const to = resolve('/(app)/source-adds/[job_id=id]', { job_id: res.data.job_id });
				// eslint-disable-next-line svelte/no-navigation-without-resolve -- the path is resolved
				await goto(res.data.created ? to : `${to}?already=1`);
			} else if (res.status === 409) {
				existing = { id: locationSourceId(res.headers.get('Location')) };
			} else if (res.status === 422) {
				const found = fieldErrors(res.data);
				if (Object.keys(found).length === 0) {
					error = describeFailure(res, '').text;
				} else {
					await showErrors(found);
				}
			} else if (res.status !== 401) {
				// A 401 fired onSessionLost: the layout is on its way to the login page.
				error = describeFailure(res, '').text;
			}
		} catch {
			error = unreachable;
		} finally {
			sending = false;
		}
	}
</script>

<svelte:head>
	<title>Add a source · ao3mirror</title>
</svelte:head>

<div class="add">
	<h1>Add a source</h1>
	<p>
		Paste an AO3 link to mirror: a tag's works, a user's or pseud's works or bookmarks, a collection, a series or a
		single work. A filtered listing keeps its filters. The mirror fetches the listing's first page, then the works, one
		request at a time.
	</p>

	<form aria-label="Add a source" onsubmit={submit} novalidate>
		<div class="field">
			<label for="{uid}-url">AO3 link</label>
			<input
				id="{uid}-url"
				type="text"
				inputmode="url"
				autocomplete="off"
				spellcheck="false"
				placeholder="https://archiveofourown.org/tags/…/works"
				required
				maxlength="2048"
				bind:value={form.url}
				aria-invalid={errors.url !== undefined}
				aria-describedby={errorId('url')}
			/>
			{#if errors.url !== undefined}
				<p id={errorId('url')} class="error small" role="alert">{errors.url}</p>
			{/if}
		</div>

		<details bind:open={more}>
			<summary>More options</summary>
			<div class="field">
				<label for="{uid}-order">Backfill order</label>
				<select
					id="{uid}-order"
					bind:value={form.order}
					aria-invalid={errors.order !== undefined}
					aria-describedby={errorId('order')}
				>
					<option value="">The mirror's default</option>
					{#each orders as o (o)}
						<option value={o}>{orderText(o)}</option>
					{/each}
				</select>
				{#if errors.order !== undefined}
					<p id={errorId('order')} class="error small" role="alert">{errors.order}</p>
				{/if}
			</div>
			<div class="field">
				<label for="{uid}-priority">Priority</label>
				<input
					id="{uid}-priority"
					type="number"
					min="-1000"
					max="1000"
					step="1"
					placeholder="0"
					bind:value={form.priority}
					aria-invalid={errors.priority !== undefined}
					aria-describedby="{uid}-priority-hint {errorId('priority') ?? ''}"
				/>
				<p id="{uid}-priority-hint" class="hint">From -1000 to 1000; higher sources are fetched first.</p>
				{#if errors.priority !== undefined}
					<p id={errorId('priority')} class="error small" role="alert">{errors.priority}</p>
				{/if}
			</div>
			<div class="field">
				<label for="{uid}-poll_interval">Check for updates every</label>
				<input
					id="{uid}-poll_interval"
					type="text"
					size="8"
					autocomplete="off"
					spellcheck="false"
					placeholder="6h"
					bind:value={form.poll}
					aria-invalid={errors.poll_interval !== undefined}
					aria-describedby="{uid}-poll-hint {errorId('poll_interval') ?? ''}"
				/>
				<p id="{uid}-poll-hint" class="hint">
					From 10m to 720h, such as 6h or 90m. Leave it blank for the mirror's default.
				</p>
				{#if errors.poll_interval !== undefined}
					<p id={errorId('poll_interval')} class="error small" role="alert">{errors.poll_interval}</p>
				{/if}
			</div>
		</details>

		<p class="hint">
			A source with more works than the mirror starts on its own waits for you to confirm it with
			<code>ao3mirror source confirm</code>.
		</p>
		<button type="submit" disabled={sending}>{sending ? 'Adding…' : 'Mirror it'}</button>
	</form>

	{#if existing !== undefined}
		<p class="notice" role="status">
			That is already a source.
			{#if existing.id !== undefined}
				<a href={resolve('/(app)/sources/[id=id]', { id: existing.id })}>See source {existing.id}</a>
			{/if}
		</p>
	{/if}
	{#if error !== ''}
		<p class="error" role="alert">{error}</p>
	{/if}

	<h2>Already mirrored?</h2>
	<OpenLink />
</div>

<style>
	.add {
		max-width: 40rem;
		margin: 0 auto;
	}

	form {
		margin-bottom: var(--space-4);
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
		margin-bottom: var(--space-3);
	}

	label {
		font-weight: bold;
	}

	input,
	select {
		font: inherit;
		max-width: 100%;
	}

	details {
		margin-bottom: var(--space-3);
	}

	summary {
		margin-bottom: var(--space-2);
		cursor: pointer;
	}

	button {
		font: inherit;
		padding: var(--space-2) var(--space-3);
	}

	.hint {
		margin: 0 0 var(--space-3);
		color: var(--color-muted);
		font-size: 0.875rem;
	}

	.field .hint {
		margin: 0;
	}

	.error {
		color: var(--color-accent);
	}

	.small {
		margin: 0;
		font-size: 0.875rem;
	}

	.notice {
		padding: var(--space-2) var(--space-3);
		border-inline-start: 4px solid var(--color-accent);
		background: var(--color-highlight);
	}
</style>
