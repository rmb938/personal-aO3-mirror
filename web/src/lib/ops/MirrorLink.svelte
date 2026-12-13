<!--
	"Mirror this on AO3" (docs/part4-ui.md stage 16b): a link to the add page with the AO3 URL of
	the series, tag, creator or collection filled in (the API's `mirror_source_url`). Adding one
	that already is a source says so there, with a link to it.
-->
<script lang="ts">
	import { resolve } from '$app/paths';

	import { mirrorHref } from '#lib/ops/add.ts';

	let { url }: { url: string } = $props();
</script>

<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the path is resolved -->
<a class="button" href={mirrorHref(resolve('/(app)/sources/new'), url)}>Mirror this on AO3</a>

<style>
	/* A link that looks like the buttons beside it (the browser's own button colors and size). */
	.button {
		display: inline-block;
		padding: 1px 6px;
		font-size: 13.3333px;
		border: 1px solid ButtonBorder;
		border-radius: 2px;
		background: ButtonFace;
		color: ButtonText;
		text-decoration: none;
	}
</style>
