// The reader settings as shared state: the settings panel changes them, and the root layout
// (syncSettings) applies and stores every change (docs/part4-ui.md stage 9a).

import { on } from 'svelte/events';

import { applySettings, parseSettings, serializeSettings, type Settings, storageKey } from './settings.ts';

/** The stored settings, or the defaults where storage is missing or unreadable. */
function stored(): Settings {
	try {
		return parseSettings(localStorage.getItem(storageKey));
	} catch {
		return parseSettings(null); // storage blocked (a privacy setting): the defaults
	}
}

/** This device's settings. Change their fields; syncSettings applies and stores them. */
export const settings: Settings = $state(stored());

/**
 * Applies the settings to <html> and stores them on every change, and takes another tab's
 * changes. Called once, by the root layout while it is created.
 */
export function syncSettings(): void {
	$effect(() => {
		applySettings(document.documentElement, settings);
		try {
			localStorage.setItem(storageKey, serializeSettings(settings));
		} catch {
			// Not stored (storage blocked or full): the settings last while the page is open.
		}
	});
	// Fired in the other tabs only, and only when the stored value changed, so the write
	// above doesn't echo back and forth.
	$effect(() =>
		on(window, 'storage', (e) => {
			if (e.key === storageKey) {
				Object.assign(settings, parseSettings(e.newValue));
			}
		})
	);
}
