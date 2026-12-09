// The saved reading places as shared state (docs/part4-ui.md stage 9b). Each change reads the
// stored places afresh, applies itself and stores the result, so a change made meanwhile in
// another tab isn't lost; syncPlaces takes the other tabs' changes.

import { on } from 'svelte/events';

import {
	type Place,
	type Places,
	parsePlaces,
	serializePlaces,
	storageKey,
	withoutPlace,
	withPlace
} from './places.ts';

/** The stored places, or undefined where storage is missing or blocked (a privacy setting). */
function stored(): Places | undefined {
	try {
		return parsePlaces(localStorage.getItem(storageKey));
	} catch {
		return undefined;
	}
}

/**
 * This device's saved places. Read `saved.places`; change them with the functions below. Each
 * change replaces the (read-only) map, so a plain Map is enough for reactivity.
 */
export const saved: { places: Places } = $state({ places: stored() ?? parsePlaces(null) });

/** Applies `change` to the stored places (or, without storage, to these) and stores the result. */
function update(change: (places: Places) => Places): void {
	const next = change(stored() ?? saved.places);
	try {
		localStorage.setItem(storageKey, serializePlaces(next));
	} catch {
		// Not stored (storage blocked or full): the change lasts while the page is open.
	}
	saved.places = next;
}

/** Saves `place` as work `id`'s. */
export function savePlace(id: number, place: Place): void {
	update((places) => withPlace(places, id, place));
}

/** Forgets work `id`'s saved place. */
export function forgetPlace(id: number): void {
	update((places) => withoutPlace(places, id));
}

/** Forgets every saved place on this device. */
export function forgetAllPlaces(): void {
	update(() => parsePlaces(null));
}

/** Takes the device's other tabs' changes. Called once, by the root layout while it is created. */
export function syncPlaces(): void {
	// Fired in the other tabs only, and only when the stored value changed.
	$effect(() =>
		on(window, 'storage', (e) => {
			// A null key is localStorage.clear(): everything is gone.
			if (e.key === storageKey || e.key === null) {
				saved.places = parsePlaces(e.newValue);
			}
		})
	);
}
