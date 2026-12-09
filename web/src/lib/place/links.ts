// Links back to a saved place (docs/part4-ui.md stage 9b).

import { resolve } from '$app/paths';

import { chapterHeading, fullWorkParam } from '#lib/work/chapters.ts';

import { percentThrough, type Place, resumeParam } from './places.ts';

/** The Continue link: the place's view, with ?resume so the reader scrolls to it. */
export function continueHref(workId: number, place: Place): string {
	if (place.view === 'chapter') {
		const chapter = resolve('/(app)/works/[id=id]/chapters/[position=position]', {
			id: workId,
			position: place.position
		});
		return `${chapter}?${resumeParam}=1`;
	}
	// The entire work (a one-shot's only view, where view_full_work changes nothing).
	return `${resolve('/(app)/works/[id=id]', { id: workId })}?${fullWorkParam}=true&${resumeParam}=1`;
}

/** The place as a person reads it: "Chapter 5, about 40% through", or for a one-shot the latter. */
export function describePlace(place: Place, chaptered: boolean): string {
	const through = percentThrough(place.fraction);
	return chaptered ? `${chapterHeading({ position: place.position })}, ${through}` : through;
}
