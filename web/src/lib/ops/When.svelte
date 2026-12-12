<!--
	A time on the scraper pages: how long ago or from now, with the date and time in the tooltip,
	or both in the text with `full`. A missing time shows `none`.
-->
<script lang="ts">
	import type { Timestamp } from '#lib/api/api.gen.ts';
	import { formatTime } from '#lib/format.ts';
	import { relativeTime } from '#lib/ops/format.ts';

	let { at, none = 'Never', full = false }: { at: Timestamp | undefined; none?: string; full?: boolean } = $props();

	// Read once: a page shows the times as they were when it loaded.
	const now = Date.now();
</script>

{#if at === undefined}
	{none}
{:else if full}
	<time datetime={at}>{relativeTime(at, now)} ({formatTime(at)})</time>
{:else}
	<time datetime={at} title={formatTime(at)}>{relativeTime(at, now)}</time>
{/if}
