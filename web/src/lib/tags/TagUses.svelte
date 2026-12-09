<!--
	A tag in a tag listing (docs/part4-ui.md stage 13e), as AO3 lists fandoms: its name linking to
	its tag page, then how many mirrored works use it. AO3 lists only canonical fandoms; the mirror
	lists every stored one, so a tag known not to be canonical says so.
-->
<script lang="ts">
	import { resolve } from '$app/paths';

	import type { TagListItem } from '#lib/api/api.gen.ts';

	let { tag }: { tag: TagListItem } = $props();
</script>

<a href={resolve('/(app)/tags/[id=id]', { id: tag.id })}>{tag.name}</a>
({tag.uses}){#if tag.canonical === false}<span class="muted"> · not canonical</span>{/if}

<style>
	.muted {
		color: var(--color-muted);
	}
</style>
