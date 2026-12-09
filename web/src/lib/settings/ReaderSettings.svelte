<!--
	The reader settings panel (docs/part4-ui.md stage 9a): a "Settings" button in the header
	opens it as a popover, and every change applies at once and is kept on this device.
-->
<script lang="ts">
	import { forgetAllPlaces, saved } from '#lib/place/state.svelte.ts';

	import { defaults, type ReadingWidth, readingWidths, stepTextSize, type Theme, themes } from './settings.ts';
	import { settings } from './state.svelte.ts';

	const placeCount = $derived(saved.places.size);
	// Forgetting every place can't be undone, so it asks first.
	let confirmForget = $state(false);

	const themeLabels: Record<Theme, string> = { system: 'System', light: 'Light', dark: 'Dark' };
	const widthLabels: Record<ReadingWidth, string> = {
		narrow: 'Narrow',
		medium: 'Medium',
		wide: 'Wide',
		full: 'Full width'
	};

	const smaller = $derived(stepTextSize(settings.textSize, -1));
	const larger = $derived(stepTextSize(settings.textSize, 1));
	const isDefault = $derived(
		settings.theme === defaults.theme &&
			settings.textSize === defaults.textSize &&
			settings.readingWidth === defaults.readingWidth
	);
</script>

<button type="button" class="open" popovertarget="reader-settings">Settings</button>

<div id="reader-settings" popover aria-labelledby="reader-settings-heading">
	<h2 id="reader-settings-heading">Settings</h2>
	<p class="hint">Kept on this device only.</p>

	<fieldset>
		<legend>Theme</legend>
		<div class="options">
			{#each themes as t (t)}
				<label><input type="radio" name="theme" value={t} bind:group={settings.theme} /> {themeLabels[t]}</label>
			{/each}
		</div>
	</fieldset>

	<fieldset>
		<legend>Work text size</legend>
		<div class="options">
			<button
				type="button"
				aria-label="Smaller text"
				disabled={smaller === undefined}
				onclick={() => {
					if (smaller !== undefined) {
						settings.textSize = smaller;
					}
				}}
			>
				A-
			</button>
			<output aria-live="polite">{settings.textSize}%</output>
			<button
				type="button"
				aria-label="Larger text"
				disabled={larger === undefined}
				onclick={() => {
					if (larger !== undefined) {
						settings.textSize = larger;
					}
				}}
			>
				A+
			</button>
		</div>
	</fieldset>

	<label class="width">
		Reading width
		<select bind:value={settings.readingWidth}>
			{#each readingWidths as w (w)}
				<option value={w}>{widthLabels[w]}</option>
			{/each}
		</select>
	</label>

	<fieldset>
		<legend>Saved places</legend>
		{#if confirmForget && placeCount > 0}
			<p class="confirm">
				Forget {placeCount === 1 ? 'your saved place' : `all ${String(placeCount)} saved places`}?
			</p>
			<div class="options">
				<button
					type="button"
					onclick={() => {
						forgetAllPlaces();
						confirmForget = false;
					}}
				>
					Forget all
				</button>
				<button type="button" onclick={() => (confirmForget = false)}>Keep them</button>
			</div>
		{:else}
			<p class="confirm">
				{placeCount === 0
					? 'No works have a saved place.'
					: placeCount === 1
						? '1 work has a saved place.'
						: `${String(placeCount)} works have a saved place.`}
			</p>
			<button type="button" disabled={placeCount === 0} onclick={() => (confirmForget = true)}>
				Forget all saved places
			</button>
		{/if}
	</fieldset>

	<p class="actions">
		<button type="button" disabled={isDefault} onclick={() => Object.assign(settings, defaults)}>
			Reset to defaults
		</button>
		<button type="button" popovertarget="reader-settings" popovertargetaction="hide">Close</button>
	</p>
</div>

<style>
	.open {
		anchor-name: --reader-settings;
	}

	/* Just under the Settings button, its right edge on the button's (anchor positioning; else
	   under the header's right end); on a phone, the width of the screen less a margin. */
	[popover] {
		position-anchor: --reader-settings;
		inset: auto var(--space-3) auto auto;
		top: 4rem;
		width: min(20rem, calc(100vw - 2 * var(--space-3)));
		margin: 0;
		padding: var(--space-3);

		/* The header keeps its items on one line each; the panel's text wraps. */
		white-space: normal;
		color: var(--color-text);
		background: var(--color-background);
		border: 1px solid var(--color-muted);
		border-radius: var(--space-1);
		box-shadow: 0 var(--space-1) var(--space-3) rgb(0 0 0 / 25%);
	}

	@supports (top: anchor(bottom)) {
		[popover] {
			top: calc(anchor(bottom) + var(--space-1));
		}
	}

	h2 {
		margin: 0;
		font-size: 1.125rem;
	}

	.hint {
		margin-block: var(--space-1) var(--space-3);
		color: var(--color-muted);
		font-size: 0.875rem;
	}

	fieldset {
		margin: 0 0 var(--space-3);
		padding: 0;
		border: none;
	}

	legend {
		margin-bottom: var(--space-1);
		padding: 0;
		font-weight: bold;
	}

	.options {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2) var(--space-3);
		align-items: center;
	}

	output {
		min-width: 3.5rem;
		text-align: center;
	}

	.confirm {
		margin: 0 0 var(--space-1);
		font-size: 0.875rem;
	}

	.width {
		margin-bottom: var(--space-3);
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
		font-weight: bold;
	}

	select {
		font-weight: normal;
	}

	.actions {
		display: flex;
		justify-content: space-between;
		gap: var(--space-2);
		margin: var(--space-3) 0 0;
	}
</style>
