<!--
	The way back to a work's saved place (docs/part4-ui.md stage 9b), on its opening views: a
	banner offering to continue there, never a jump, and a way to forget it.
-->
<script lang="ts">
	import { continueHref, describePlace } from './links.ts';
	import { forgetPlace, saved } from './state.svelte.ts';

	let { workId, chaptered }: { workId: number; chaptered: boolean } = $props();

	const at = $derived(saved.places.get(workId));
</script>

{#if at !== undefined}
	<section class="place-offer" aria-label="Your saved place">
		<p>Your saved place: {describePlace(at, chaptered)}.</p>
		<p class="actions">
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- continueHref resolves -->
			<a href={continueHref(workId, at)}>Continue reading</a>
			<button
				type="button"
				onclick={() => {
					forgetPlace(workId);
				}}
			>
				Forget my place
			</button>
		</p>
	</section>
{/if}

<style>
	.place-offer {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1) var(--space-3);
		align-items: baseline;
		justify-content: space-between;
		margin-block: var(--space-2);
		padding: var(--space-2) var(--space-3);
		border-inline-start: 4px solid var(--color-accent);
		background: color-mix(in srgb, var(--color-accent) 8%, transparent);
	}

	p {
		margin: 0;
	}

	.actions {
		display: flex;
		gap: var(--space-3);
		align-items: baseline;
	}
</style>
