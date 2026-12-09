<!--
	Newer and Older links between the pages of a list (docs/part4-ui.md stage 13a). The links keep
	the URL's other params, so a sorted or filtered list stays so from page to page.
-->
<script lang="ts">
	import { page } from '$app/state';

	import { pageHref } from './paging.ts';

	interface Props {
		/** The page shown, 1 to `pages`. */
		current: number;
		/** How many pages the list has. Nothing shows when it is 1. */
		pages: number;
		/** The links' words, for a list in another order than newest first (fandoms by name). */
		previous?: string;
		next?: string;
	}

	let { current, pages, previous = 'Newer', next = 'Older' }: Props = $props();
</script>

{#if pages > 1}
	<nav class="pager" aria-label="Pages">
		{#if current > 1}
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the current URL's path, already resolved -->
			<a href={pageHref(page.url, current - 1)} rel="prev">← {previous}</a>
		{/if}
		{#if current < pages}
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the current URL's path, already resolved -->
			<a href={pageHref(page.url, current + 1)} rel="next">{next} →</a>
		{/if}
	</nav>
{/if}

<style>
	.pager {
		display: flex;
		justify-content: space-between;
		margin-top: var(--space-3);
	}

	/* Alone on the first page, Older still sits on the right. */
	.pager [rel='next'] {
		margin-inline-start: auto;
	}
</style>
