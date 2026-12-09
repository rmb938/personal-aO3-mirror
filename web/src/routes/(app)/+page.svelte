<!--
	The home page (docs/part4-ui.md stage 8a): every mirrored work, most recently updated first,
	a page at a time. Browsing and search come in Part 4b.
-->
<script lang="ts">
	import { listWorks, type listWorksResponse } from '#lib/api/api.gen.ts';
	import WorkList from '#lib/works/WorkList.svelte';

	function load(n: number, perPage: number): Promise<listWorksResponse> {
		return listWorks({ page: n, per_page: perPage });
	}
</script>

<svelte:head>
	<title>ao3mirror</title>
</svelte:head>

<div class="home">
	<h1>Works</h1>
	<WorkList {load}>
		{#snippet empty()}
			<p>Nothing is mirrored yet. Add a source with <code>ao3mirror source add</code>.</p>
		{/snippet}
	</WorkList>
</div>

<style>
	.home {
		max-width: var(--reading-width);
		margin: 0 auto;
	}
</style>
