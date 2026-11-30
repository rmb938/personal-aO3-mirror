// The reader settings (docs/part4-ui.md stage 9a): the theme, the work text's size and the
// reading width, kept per device in localStorage. They hold no fanwork, only these choices.
//
// Each setting is a short token, set on <html> as a data attribute that app.css styles
// (data-theme, data-text-size, data-reading-width). settings-boot.js copies the stored
// tokens there before the page paints, so a page never shows the defaults first; it takes
// any short token, and this module's parse decides which are real (CSS ignores the rest).

/** The localStorage key. settings-boot.js reads the same one. */
export const storageKey = 'ao3mirror.settings';

export const themes = ['system', 'light', 'dark'] as const;
export type Theme = (typeof themes)[number];

/** Text sizes as percentages of the UI's size, smallest first. */
export const textSizes = ['85', '100', '115', '130', '150', '175'] as const;
export type TextSize = (typeof textSizes)[number];

/** Reading widths, narrowest first; app.css gives each its measure. */
export const readingWidths = ['narrow', 'medium', 'wide', 'full'] as const;
export type ReadingWidth = (typeof readingWidths)[number];

export interface Settings {
	theme: Theme;
	textSize: TextSize;
	readingWidth: ReadingWidth;
}

export const defaults: Readonly<Settings> = { theme: 'system', textSize: '100', readingWidth: 'medium' };

function oneOf<T extends string>(options: readonly T[], value: unknown, fallback: T): T {
	return options.find((o) => o === value) ?? fallback;
}

/** The settings stored as `raw` (localStorage's value, or null): each unknown one is its default. */
export function parseSettings(raw: string | null): Settings {
	let stored: unknown;
	try {
		stored = raw === null ? undefined : JSON.parse(raw);
	} catch {
		stored = undefined;
	}
	const s: Partial<Record<keyof Settings, unknown>> = typeof stored === 'object' && stored !== null ? stored : {};
	return {
		theme: oneOf(themes, s.theme, defaults.theme),
		textSize: oneOf(textSizes, s.textSize, defaults.textSize),
		readingWidth: oneOf(readingWidths, s.readingWidth, defaults.readingWidth)
	};
}

/** The stored form: exactly the three settings, so nothing else ever reaches storage. */
export function serializeSettings(s: Settings): string {
	const { theme, textSize, readingWidth } = s;
	return JSON.stringify({ theme, textSize, readingWidth });
}

/** Sets the settings' data attributes on `root` (<html>), as settings-boot.js does. */
export function applySettings(root: HTMLElement, s: Settings): void {
	root.dataset['theme'] = s.theme;
	root.dataset['textSize'] = s.textSize;
	root.dataset['readingWidth'] = s.readingWidth;
}

/** The text size one step smaller (-1) or larger (+1), or undefined at either end. */
export function stepTextSize(size: TextSize, step: -1 | 1): TextSize | undefined {
	return textSizes[textSizes.indexOf(size) + step];
}
