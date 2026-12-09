<!--
	"Download EPUB" (docs/part4-ui.md stage 10a, and a series' in 10b-b): builds the EPUB in the
	browser and saves it, showing how far it has got, and what went wrong with a way to try again.
-->
<script lang="ts">
	import { unreachable } from '#lib/auth/messages.ts';

	import type { Outcome, Progress } from './download.ts';

	let {
		label,
		run,
		describedby
	}: {
		/** The button's text. */
		label: string;
		/** Builds and saves the book: downloadEpub or downloadSeriesEpub. */
		run: (progress: (p: Progress) => void) => Promise<Outcome>;
		/** The id of what names the book, when the label alone doesn't. */
		describedby?: string;
	} = $props();

	type State =
		| { kind: 'idle' }
		| { kind: 'working'; progress: Progress | undefined }
		| { kind: 'saved' }
		| { kind: 'failed'; text: string };
	let state: State = $state({ kind: 'idle' });

	function chaptersOf(part: { position: number | undefined } | undefined): string {
		if (part === undefined) {
			return 'the chapters';
		}
		return part.position === undefined ? "a part's chapters" : `part ${String(part.position)}'s chapters`;
	}

	function describe(p: Progress | undefined): string {
		if (p === undefined) {
			return 'Preparing the EPUB…';
		}
		switch (p.step) {
			case 'works':
				return `Fetching the works (${String(p.done)} of ${String(p.total)})…`;
			case 'chapters': {
				const what = chaptersOf(p.part);
				return p.done === 0 ? `Fetching ${what}…` : `Fetching ${what} (${String(p.done)} of ${String(p.total)})…`;
			}
			case 'images':
				return `Fetching the images (${String(p.done)} of ${String(p.total)})…`;
			case 'building':
				return 'Building the EPUB…';
		}
	}

	async function download(): Promise<void> {
		state = { kind: 'working', progress: undefined };
		try {
			const outcome = await run((progress) => {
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
	<button type="button" onclick={download} disabled={state.kind === 'working'} aria-describedby={describedby}>
		{state.kind === 'failed' ? 'Try again' : label}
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
