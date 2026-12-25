<!--
	The Fandoms page (docs/part4-ui.md stage 13e), after AO3's /media: each medium the mirror
	knows of, with its five most used fandoms and a link to all of them, a page of media at a time.
-->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';

	import { listMedia, type MediumList } from '#lib/api/api.gen.ts';
	import { describeFailure, unreachable } from '#lib/auth/messages.ts';
	import TagUses from '#lib/tags/TagUses.svelte';
	import Pager from '#lib/works/Pager.svelte';
	import { currentPage, pageCount } from '#lib/works/paging.ts';

	const perPage = 50;

	let list: MediumList | undefined = $state();
	let error = $state('');
	/** Counts fetches, so only the latest one's answer is shown. */
	let latest = 0;

	const current = $derived(currentPage(page.url));
	const pages = $derived(list === undefined ? 1 : pageCount(list.total, perPage));

	async function fetchPage(n: number): Promise<void> {
		const mine = ++latest;
		error = '';
		try {
			const res = await listMedia({ page: n, per_page: perPage });
			if (mine !== latest) {
				return; // the user has gone on to another page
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

	$effect(() => {
		void fetchPage(current);
	});
</script>

<svelte:head>
	<title>Fandoms · ao3mirror</title>
</svelte:head>

<div class="media">
	<h1>Fandoms</h1>
	{#if error !== ''}
		<p class="error" role="alert">{error}</p>
	{:else if list === undefined}
		<p class="muted" aria-live="polite">Loading…</p>
	{:else if list.total === 0}
		<p class="muted">No mirrored fandom names a medium yet.</p>
	{:else}
		{#each list.items as m (m.id)}
			{const all = $derived(resolve('/(app)/media/[id=id]', { id: m.id }))}
			<section aria-labelledby="medium-{m.id}">
				<h2 id="medium-{m.id}"><a href={all}>{m.name}</a></h2>
				<ol aria-label="Most used {m.name} fandoms">
					{#each m.fandoms as f (f.id)}
						<li><TagUses tag={f} /></li>
					{/each}
				</ol>
				<!-- The heading links there too; this says how many more there are. -->
				{#if m.fandoms_total > m.fandoms.length}
					<p><a href={all}>All {m.fandoms_total} fandoms</a></p>
				{/if}
			</section>
		{/each}
		<Pager {current} {pages} previous="Previous" next="Next" />
	{/if}
</div>

<style>
	.media {
		max-width: var(--reading-width);
		margin: 0 auto;
	}

	h2 {
		margin-bottom: var(--space-1);
		font-size: 1.125rem;
	}

	ol {
		margin: 0;
	}

	section p {
		margin-top: var(--space-1);
	}

	.muted {
		color: var(--color-muted);
	}

	.error {
		color: var(--color-accent);
	}
</style>
