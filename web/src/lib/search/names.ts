// The name a tag or creator search looks for: the API's rules for it, so the UI catches a name the
// API would refuse (a 422) before sending it.

/** The API's caps on a name to look for (internal/web/api/request/tag_query.go, creator_query.go). */
export interface NameCaps {
	/** How the message names the field ("A tag name to look for"). */
	what: string;
	maxRunes: number;
	maxWords: number;
}

/** A tag search's name: 256 characters, 16 words. */
export const tagNameCaps: NameCaps = { what: 'A tag name to look for', maxRunes: 256, maxWords: 16 };

/** A creator search's name (AO3 caps logins and pseuds at 40 characters each): 128, 16 words. */
export const creatorNameCaps: NameCaps = { what: 'A creator name to look for', maxRunes: 128, maxWords: 16 };

/**
 * Why the API would refuse `name`, or undefined when it would take it: at most `maxRunes`
 * characters, no control characters, and 1 to `maxWords` words (split at Unicode spaces, as Go's
 * strings.Fields).
 */
export function nameProblem(name: string, { what, maxRunes, maxWords }: NameCaps): string | undefined {
	// The API counts code points (Go runes), which is what spreading a string gives.
	// eslint-disable-next-line @typescript-eslint/no-misused-spread -- code points are meant, not graphemes
	if (!name.isWellFormed() || [...name].length > maxRunes || /\p{Cc}/u.test(name)) {
		return `${what} must be at most ${String(maxRunes)} characters, with no control characters.`;
	}
	const words = name.split(/\p{White_Space}+/u).filter((w) => w !== '');
	if (words.length === 0 || words.length > maxWords) {
		return `${what} must have 1 to ${String(maxWords)} words.`;
	}
	return undefined;
}
