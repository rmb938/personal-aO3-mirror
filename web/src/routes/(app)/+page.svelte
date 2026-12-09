<!--
	The home page (docs/part4-ui.md stages 8a and 14a): every mirrored work, most recently updated
	first unless the reader sorts or filters it, a page at a time.
-->
<script lang="ts">
	import { listWorks, queryWorks } from '#lib/api/api.gen.ts';
	import WorkList from '#lib/works/WorkList.svelte';
</script>

<svelte:head>
	<title>ao3mirror</title>
</svelte:head>

<div class="home">
	<h1>Works</h1>
	<WorkList list={listWorks} query={queryWorks}>
		{#snippet empty()}
			<p>Nothing is mirrored yet. Add a source with <code>ao3mirror source add</code>.</p>
		{/snippet}
	</WorkList>
</div>

<style>
	.home {
		max-width: var(--list-page-width);
		margin: 0 auto;
	}
</style>
