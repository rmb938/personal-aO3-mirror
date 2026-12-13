<!--
	"Open an AO3 link" (docs/part4-ui.md stage 16d), on the home page and the add page: the API
	reads the pasted link (`QUERY /ao3-links`, under the search rate limit) and the box opens its
	local page (a chapter at its position), or offers to mirror it through the add page. Nothing is
	sent until the button is pressed.
-->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { goto } from '$app/navigation';

	import { queryAO3Link } from '#lib/api/api.gen.ts';
	import { unreachable } from '#lib/auth/messages.ts';
	import { fieldErrors, mirrorHref } from '#lib/ops/add.ts';
	import { type LinkTarget, type LocalPage, linkTarget } from '#lib/ops/open.ts';
	import { searchFailure } from '#lib/search/failure.ts';

	const uid = $props.id();

	let url = $state('');
	let sending = $state(false);
	/** Why the link can't be read, under the box. */
	let invalid = $state('');
	/** Any other failure. */
	let error = $state('');
	/** The answer for a link with no local page, and the URL it was for. */
	let offer = $state<{ target: Exclude<LinkTarget, LocalPage>; url: string } | undefined>();

	function href(p: LocalPage): string {
		switch (p.page) {
			case 'work':
				return resolve('/(app)/works/[id=id]', { id: p.id });
			case 'chapter':
				return resolve('/(app)/works/[id=id]/chapters/[position=position]', { id: p.id, position: p.position });
			case 'tag':
				return resolve('/(app)/tags/[id=id]', { id: p.id });
			case 'series':
				return resolve('/(app)/series/[id=id]', { id: p.id });
			case 'creator':
				return resolve('/(app)/creators/[id=id]', { id: p.id });
			case 'collection':
				return resolve('/(app)/collections/[id=id]', { id: p.id });
		}
	}

	async function submit(e: SubmitEvent): Promise<void> {
		e.preventDefault();
		if (sending) {
			return;
		}
		invalid = '';
		error = '';
		offer = undefined;
		const link = url.trim();
		if (link === '') {
			invalid = 'Paste an AO3 link.';
			return;
		}
		sending = true;
		try {
			const res = await queryAO3Link({ url: link });
			if (res.status === 200) {
				const target = linkTarget(res.data);
				if (target.page === 'mirror' || target.page === 'none') {
					offer = { target, url: link };
				} else {
					// eslint-disable-next-line svelte/no-navigation-without-resolve -- href resolves every path
					await goto(href(target));
				}
				return;
			}
			// A link the API can't read is a 422 at /url: its catalogue detail says why.
			const why = res.status === 422 ? fieldErrors(res.data).url : undefined;
			if (why !== undefined) {
				invalid = why;
			} else if (res.status !== 401) {
				// A 401 fired onSessionLost: the layout is on its way to the login page.
				error = searchFailure(res);
			}
		} catch {
			error = unreachable;
		} finally {
			sending = false;
		}
	}
</script>

<form class="open" onsubmit={submit} novalidate>
	<label for="{uid}-url">Open an AO3 link</label>
	<div class="row">
		<input
			id="{uid}-url"
			type="text"
			inputmode="url"
			autocomplete="off"
			spellcheck="false"
			placeholder="https://archiveofourown.org/works/…"
			maxlength="2048"
			bind:value={url}
			aria-invalid={invalid !== ''}
			aria-describedby={invalid === '' ? undefined : `${uid}-error`}
		/>
		<button type="submit" disabled={sending}>{sending ? 'Opening…' : 'Open'}</button>
	</div>
	{#if invalid !== ''}
		<p id="{uid}-error" class="error small" role="alert">{invalid}</p>
	{/if}
	{#if offer !== undefined}
		<p class="notice" role="status">
			{#if offer.target.page === 'none'}
				That chapter isn't in your mirror, and a chapter link without its work can't be mirrored. Paste the link of its
				work instead.
			{:else}
				{offer.target.why === 'no-page'
					? 'Bookmarks have no page of their own in the mirror.'
					: 'Not in the mirror yet.'}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the path is resolved -->
				<a href={mirrorHref(resolve('/(app)/sources/new'), offer.url)} onclick={() => (offer = undefined)}>
					{offer.target.why === 'no-page' ? 'Mirror them?' : 'Mirror it?'}
				</a>
			{/if}
		</p>
	{/if}
	{#if error !== ''}
		<p class="error" role="alert">{error}</p>
	{/if}
</form>

<style>
	.open {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
		margin-bottom: var(--space-4);
	}

	label {
		font-weight: bold;
	}

	.row {
		display: flex;
		gap: var(--space-2);
	}

	input {
		flex: 1;
		min-width: 0;
		font: inherit;
	}

	button {
		font: inherit;
		padding: var(--space-1) var(--space-3);
	}

	.error {
		margin: 0;
		color: var(--color-accent);
	}

	.small {
		font-size: 0.875rem;
	}

	.notice {
		margin: 0;
		padding: var(--space-2) var(--space-3);
		border-inline-start: 4px solid var(--color-accent);
		background: var(--color-highlight);
	}
</style>
