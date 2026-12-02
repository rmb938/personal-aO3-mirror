// Display formatting shared by the pages.

/**
 * A time as a date and time in the browser's locale and time zone: an API timestamp (RFC 3339)
 * or milliseconds since the epoch (a saved place's savedAt).
 */
export function formatTime(ts: string | number, locale?: string): string {
	const d = new Date(ts);
	if (Number.isNaN(d.getTime())) {
		return String(ts);
	}
	return d.toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
}
