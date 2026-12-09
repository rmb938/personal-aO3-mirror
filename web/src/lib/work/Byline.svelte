<!--
	A work's creators in byline order, each a link to its creator page, or Anonymous.
-->
<script lang="ts">
	import { resolve } from '$app/paths';

	import type { WorkCreator } from '#lib/api/api.gen.ts';

	import { creatorName } from './meta.ts';

	let { creators, anonymous }: { creators: WorkCreator[]; anonymous: boolean } = $props();
</script>

<!-- The separator is an expression: Svelte would trim a space written at a block's edge. -->
{#if anonymous || creators.length === 0}Anonymous{:else}{#each creators as c, i (c.id)}{i > 0 ? ', ' : ''}<a
			rel="author"
			href={resolve('/(app)/creators/[id=id]', { id: c.id })}
		>
			{creatorName(c)}
		</a>{/each}{/if}
