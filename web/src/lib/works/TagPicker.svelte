<!--
	One of the "Sort and filter" panel's tag lists (docs/part4-ui.md Part 4b, "Tag picker", stage
	14b-2): the chosen tags as chips with their names, and a box that looks tags up by name. Typing
	2 or more characters runs QUERY /tags (300 ms after the last key, at most 10 answers,
	canonical first); picking one adds it. The panel owns the lists: this only says what was
	picked or removed, and the change applies when the panel is submitted.
-->
<script lang="ts">
	import { onDestroy } from 'svelte';

	import { queryTags, type TagListItem, TagSort } from '#lib/api/api.gen.ts';
	import { problemSlug } from '#lib/api/problem.ts';
	import { describeFailure, plural, retryAfterSeconds, unreachable } from '#lib/auth/messages.ts';
	import { minPickerChars, pickerOrder, tagNameProblem } from '#lib/search/tags.ts';
	import { maxFilterTags } from '#lib/search/works.ts';
	import { tagTypeLabel } from '#lib/work/meta.ts';

	interface Props {
		/** The box's label, as AO3's sidebar words it ("Other tags to include"). */
		label: string;
		/** This list's tags, in the order chosen. */
		ids: readonly number[];
		/** Tags by ID as far as known: null for one the mirror doesn't have. */
		names: ReadonlyMap<number, TagListItem | null>;
		/** Every tag chosen in either list, so neither offers it again. */
		taken: ReadonlySet<number>;
		onpick: (tag: TagListItem) => void;
		onremove: (id: number) => void;
	}

	let { label, ids, names, taken, onpick, onremove }: Props = $props();

	const debounceMs = 300;
	const maxSuggestions = 10;

	const uid = $props.id();
	let text = $state('');
	let suggestions: TagListItem[] = $state([]);
	/** The open list's highlighted option, or -1. */
	let active = $state(-1);
	let open = $state(false);
	/** Why there are no suggestions: a refused name, no match, a failure. Empty while there are. */
	let note = $state('');
	let timer: ReturnType<typeof setTimeout> | undefined;
	/** Counts searches, so only the latest one's answer is shown. */
	let latest = 0;

	const full = $derived(ids.length >= maxFilterTags);
	const activeId = $derived(active < 0 ? undefined : `${uid}-option-${String(active)}`);

	onDestroy(() => {
		clearTimeout(timer);
	});

	/** The chip's text for a tag: its name, or what is known about it. */
	function chipName(id: number): string {
		const tag = names.get(id);
		if (tag === undefined) {
			return `Tag ${String(id)}`;
		}
		return tag === null ? `Tag ${String(id)} (not in your mirror)` : tag.name;
	}

	function close(): void {
		open = false;
		active = -1;
	}

	function typed(): void {
		clearTimeout(timer);
		latest++; // an answer for older text no longer fits
		const name = text.trim();
		if (name.length < minPickerChars) {
			suggestions = [];
			note = '';
			close();
			return;
		}
		const problem = tagNameProblem(name);
		if (problem !== undefined) {
			suggestions = [];
			note = problem;
			open = true;
			return;
		}
		timer = setTimeout(() => void search(name), debounceMs);
	}

	async function search(name: string): Promise<void> {
		const mine = ++latest;
		try {
			const res = await queryTags({ name, sort: TagSort.uses }, { page: 1, per_page: maxSuggestions });
			if (mine !== latest) {
				return; // more was typed since
			}
			if (res.status === 200) {
				suggestions = pickerOrder(res.data.items, taken);
				note = suggestions.length === 0 ? 'No mirrored tag matches.' : '';
			} else if (problemSlug(res.data) === 'rate-limited') {
				const wait = retryAfterSeconds(res.headers);
				suggestions = [];
				note =
					wait === undefined
						? 'Searching too fast. Try again in a moment.'
						: `Searching too fast. Try again in ${plural(wait, 'second')}.`;
			} else if (res.status !== 401) {
				// A 401 fired onSessionLost: the layout is on its way to the login page.
				suggestions = [];
				note = describeFailure(res, '').text;
			}
			active = -1;
			open = true;
		} catch {
			if (mine === latest) {
				suggestions = [];
				note = unreachable;
				open = true;
			}
		}
	}

	function pick(tag: TagListItem): void {
		onpick(tag);
		text = '';
		suggestions = [];
		note = '';
		latest++;
		close();
	}

	function keydown(e: KeyboardEvent): void {
		if (e.key === 'Escape' && open) {
			e.preventDefault();
			close();
		} else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			if (suggestions.length === 0) {
				return;
			}
			e.preventDefault();
			open = true;
			const step = e.key === 'ArrowDown' ? 1 : -1;
			active = (active + step + suggestions.length) % suggestions.length;
		} else if (e.key === 'Enter' && open && active >= 0) {
			// Picks the highlighted tag rather than submitting the panel.
			e.preventDefault();
			const tag = suggestions[active];
			if (tag !== undefined) {
				pick(tag);
			}
		}
	}
</script>

<div class="picker">
	<label for="{uid}-input">{label}</label>
	{#if ids.length > 0}
		<ul class="chips" aria-label={label}>
			{#each ids as id (id)}
				{@const name = chipName(id)}
				<li>
					<span>{name}</span>
					<button
						type="button"
						aria-label="Remove {name}"
						onclick={() => {
							onremove(id);
						}}
					>
						×
					</button>
				</li>
			{/each}
		</ul>
	{/if}
	<input
		id="{uid}-input"
		type="text"
		role="combobox"
		autocomplete="off"
		aria-autocomplete="list"
		aria-expanded={open}
		aria-controls="{uid}-list"
		aria-activedescendant={activeId}
		aria-describedby={full ? `${uid}-full` : undefined}
		disabled={full}
		maxlength={256}
		bind:value={text}
		oninput={typed}
		onkeydown={keydown}
		onblur={close}
	/>
	{#if full}
		<p id="{uid}-full" class="muted">At most {maxFilterTags} tags.</p>
	{/if}
	<!-- Pressing an option mustn't blur the box first, which would shut the list. -->
	<ul id="{uid}-list" role="listbox" aria-label="{label}: matching tags" hidden={!open || suggestions.length === 0}>
		{#each suggestions as tag, i (tag.id)}
			<!-- The box takes the keys (arrows, Enter) and points at the option: the combobox pattern. -->
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<li
				id="{uid}-option-{i}"
				role="option"
				aria-selected={i === active}
				onpointerdown={(e) => {
					e.preventDefault();
				}}
				onclick={() => {
					pick(tag);
				}}
			>
				{tag.name}
				<span class="muted">
					{tagTypeLabel(tag.type, 1)}{#if tag.canonical === false}, not canonical{/if} · {plural(tag.uses, 'use')}
				</span>
			</li>
		{/each}
	</ul>
	{#if open && note !== ''}
		<p class="note" role="status">{note}</p>
	{/if}
</div>

<style>
	.picker {
		position: relative;
		margin-bottom: var(--space-3);
	}

	label {
		display: block;
		margin-bottom: var(--space-1);
		font-weight: bold;
	}

	input {
		box-sizing: border-box;
		width: 100%;
	}

	.muted {
		color: var(--color-muted);
	}

	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1);
		margin: 0 0 var(--space-1);
		padding: 0;
		list-style: none;
	}

	.chips li {
		display: inline-flex;
		gap: var(--space-1);
		align-items: center;
		padding: 0 0 0 var(--space-2);
		border: 1px solid var(--color-muted);
		border-radius: var(--space-1);
	}

	.chips button {
		padding: 0 var(--space-2);
		border: none;
		background: none;
		cursor: pointer;
	}

	[role='listbox'] {
		position: absolute;
		z-index: 1;
		right: 0;
		left: 0;
		margin: 0;
		padding: 0;
		border: 1px solid var(--color-muted);
		border-radius: var(--space-1);
		background: var(--color-background);
		list-style: none;
	}

	[role='listbox'][hidden] {
		display: none;
	}

	[role='option'] {
		padding: var(--space-1) var(--space-2);
		cursor: pointer;
	}

	[role='option'] .muted {
		display: block;
		font-size: 0.875rem;
	}

	[role='option'][aria-selected='true'],
	[role='option']:hover {
		background: color-mix(in srgb, var(--color-accent) 12%, transparent);
	}

	.note {
		margin: var(--space-1) 0 0;
		color: var(--color-muted);
		font-size: 0.875rem;
	}
</style>
