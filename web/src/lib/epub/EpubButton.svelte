<!--
	"Download EPUB" (docs/part4-ui.md stage 10a): builds the work's EPUB in the browser and saves
	it, showing how far it has got, and what went wrong with a way to try again.
-->
<script lang="ts">
	import type { Work } from '#lib/api/api.gen.ts';
	import { unreachable } from '#lib/auth/messages.ts';

	import { downloadEpub, type Progress } from './download.ts';

	let { work }: { work: Work } = $props();

	type State =
		| { kind: 'idle' }
		| { kind: 'working'; progress: Progress | undefined }
		| { kind: 'saved' }
		| { kind: 'failed'; text: string };
	let state: State = $state({ kind: 'idle' });

	function describe(p: Progress | undefined): string {
		if (p === undefined) {
			return 'Preparing the EPUB…';
		}
		switch (p.step) {
			case 'chapters':
				return p.done === 0 ? 'Fetching the chapters…' : `Fetching the chapters (${String(p.done)} of ${String(p.total)})…`;
			case 'images':
				return `Fetching the images (${String(p.done)} of ${String(p.total)})…`;
			case 'building':
				return 'Building the EPUB…';
		}
	}

	async function download(): Promise<void> {
		state = { kind: 'working', progress: undefined };
		try {
			const outcome = await downloadEpub(work, (progress) => {
				state = { kind: 'working', progress };
			});
			state =
				outcome.kind === 'saved'
					? { kind: 'saved' }
					: outcome.kind === 'failed'
						? { kind: 'failed', text: outcome.text }
						: { kind: 'idle' };
		} catch {
			state = { kind: 'failed', text: unreachable };
		}
	}
</script>

<span class="epub">
	<button type="button" onclick={download} disabled={state.kind === 'working'}>
		{state.kind === 'failed' ? 'Try again' : 'Download EPUB'}
	</button>
	<!-- A live region, not role=status: the page's one status is "Save my place"'s note. -->
	<span class="epub-status" aria-live="polite">
		{#if state.kind === 'working'}
			{describe(state.progress)}
		{:else if state.kind === 'saved'}
			EPUB saved.
		{/if}
	</span>
	{#if state.kind === 'failed'}
		<span class="error" role="alert">Couldn't make the EPUB: {state.text}</span>
	{/if}
</span>

<style>
	.epub {
		display: inline-flex;
		flex-wrap: wrap;
		gap: var(--space-1) var(--space-2);
		align-items: center;
		justify-content: center;
	}

	.epub-status {
		color: var(--color-muted);
	}

	.error {
		color: var(--color-accent);
	}
</style>
