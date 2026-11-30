<script lang="ts">
	import '../app.css';

	import type { Snippet } from 'svelte';

	import { syncPlaces } from '#lib/place/state.svelte.ts';
	import { syncSettings } from '#lib/settings/state.svelte.ts';

	let { children }: { children: Snippet } = $props();

	// The reader settings apply on every page (settings-boot.js set them before the first paint).
	syncSettings();
	// The saved reading places follow the device's other tabs.
	syncPlaces();
</script>

<main>
	{@render children()}
</main>

<style>
	main {
		padding: var(--space-3);
	}
</style>
