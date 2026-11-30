<script lang="ts">
	import '../app.css';

	import type { Snippet } from 'svelte';

	import { syncSettings } from '#lib/settings/state.svelte.ts';

	let { children }: { children: Snippet } = $props();

	// The reader settings apply on every page (settings-boot.js set them before the first paint).
	syncSettings();
</script>

<main>
	{@render children()}
</main>

<style>
	main {
		padding: var(--space-3);
	}
</style>
