// Applies the stored reader settings to <html> before the page paints, so a page never shows
// the default theme or size first (docs/part4-ui.md stage 9a). A classic script in app.html's
// <head>, loaded from a file since the CSP allows no inline script; the build serves it as is,
// under a content-hashed name (scripts/externalize-boot.js), so it must not import anything.
//
// It copies only short lowercase tokens; settings.ts decides which are real once the app
// starts (and app.css ignores any other), so the two never need to agree on more than the key
// and the attribute names, which settings.test.ts checks.
(function () {
	'use strict';
	try {
		/** @type {unknown} */
		const stored = JSON.parse(localStorage.getItem('ao3mirror.settings') ?? 'null');
		if (typeof stored !== 'object' || stored === null) {
			return;
		}
		const root = document.documentElement;
		for (const key of ['theme', 'textSize', 'readingWidth']) {
			/** @type {unknown} */
			const value = /** @type {Record<string, unknown>} */ (stored)[key];
			if (typeof value === 'string' && /^[a-z0-9]{1,12}$/.test(value)) {
				root.dataset[key] = value;
			}
		}
	} catch {
		// Storage blocked or the value unreadable: the defaults, until the app starts.
	}
})();
