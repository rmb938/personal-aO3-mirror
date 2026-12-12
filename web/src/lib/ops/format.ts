// Wording for the read-only scraper pages (docs/part4-ui.md stage 15): the status page, the
// sources and their jobs. Pure, so it is unit-tested; the pages add the links.

import type {
	Backfill,
	DaemonPacer,
	Duration,
	Job,
	JobErrorCode,
	JobKind,
	JobState,
	Order,
	Source,
	SourceKind,
	SourceState,
	StatusJobsItem,
	StatusPartialSeriesItem,
	Timestamp
} from '#lib/api/api.gen.ts';
import { formatTime } from '#lib/format.ts';

export const sourceStateLabels: Record<SourceState, string> = {
	pending_confirm: 'Waiting for confirmation',
	active: 'Active',
	paused: 'Paused',
	cancelled: 'Cancelled',
	done_backfill: 'Backfill done'
};

export const sourceKindLabels: Record<SourceKind, string> = {
	tag: 'Tag',
	user: 'User',
	pseud: 'Pseud',
	user_bookmarks: 'Bookmarks',
	series: 'Series',
	collection: 'Collection',
	work: 'Work'
};

export const jobStateLabels: Record<JobState, string> = {
	queued: 'Queued',
	running: 'Running',
	done: 'Done',
	failed: 'Failed',
	cancelled: 'Cancelled'
};

export const jobKindLabels: Record<JobKind, string> = {
	poll: 'Poll',
	backfill: 'Backfill',
	work: 'Work fetch',
	tag_info: 'Tag info',
	series_info: 'Series info',
	source_add: 'Source add'
};

/**
 * A source as one line: its kind and target. A series or work source names its ID (the page
 * links it); the others name their tag, user or collection.
 */
export function sourceTitle(s: Pick<Source, 'kind' | 'target' | 'target_id'>): string {
	const kind = sourceKindLabels[s.kind];
	return s.target_id === undefined ? `${kind}: ${s.target}` : `${kind} ${String(s.target_id)}`;
}

/** How far a source's works are mirrored: "2 of 120 works mirrored" (or "of ?" before AO3's count). */
export function mirroredText(s: Pick<Source, 'fetched_works' | 'total_works'>): string {
	const total = s.total_works === null ? '?' : s.total_works.toLocaleString();
	return `${s.fetched_works.toLocaleString()} of ${total} ${s.total_works === 1 ? 'work' : 'works'} mirrored`;
}

const orderFields: Record<string, string> = {
	author: 'Creator',
	bookmarks: 'Bookmarks',
	comments: 'Comments',
	created: 'Date posted',
	hits: 'Hits',
	kudos: 'Kudos',
	revised: 'Date updated',
	title: 'Title',
	words: 'Word count'
};

/** A listing order as AO3's sort names it: "Kudos, descending". */
export function orderText(o: Order): string {
	const i = o.lastIndexOf('_');
	const field = orderFields[o.slice(0, i)] ?? o.slice(0, i);
	return `${field}, ${o.slice(i + 1) === 'asc' ? 'ascending' : 'descending'}`;
}

/** Where a source's backfill stands, as phrases; empty when it has none. */
export function backfillText(b: Backfill | undefined, locale?: string): string[] {
	if (b === undefined) {
		return [];
	}
	const out = [b.next_page > 0 ? `Next listing page: ${String(b.next_page)}` : 'Listing walk done'];
	if (b.order !== undefined) {
		out.push(`order ${orderText(b.order)}`);
	}
	if (b.window_start_on !== undefined || b.window_end_on !== undefined) {
		out.push(`works updated ${b.window_start_on ?? '…'} to ${b.window_end_on ?? '…'}`);
	}
	if (b.rescan === true) {
		const since = b.rescan_started_at === undefined ? '' : ` since ${formatTime(b.rescan_started_at, locale)}`;
		out.push(`rescanning${since}`);
	}
	if (b.blocked_parser !== undefined) {
		out.push(`stopped: parser version ${String(b.blocked_parser)} couldn't read the next page`);
	}
	if (b.retry_at !== undefined) {
		out.push(`the next page is tried again at ${formatTime(b.retry_at, locale)}`);
	}
	return out;
}

const targetNouns: Record<JobKind, string> = {
	poll: 'page',
	backfill: 'page',
	work: 'work',
	tag_info: 'tag',
	series_info: 'series',
	source_add: 'add'
};

/** What a job works on: "page 3", "work 1601" (AO3's work IDs, as the mirror's are). */
export function jobTargetText(j: Pick<Job, 'kind' | 'target'>): string {
	return `${targetNouns[j.kind]} ${String(j.target)}`;
}

/**
 * What a partial series lacks: "2 of 4 works mirrored; missing part 4; not fetched yet: work
 * 1501".
 */
export function partialSeriesText(
	ps: Pick<StatusPartialSeriesItem, 'mirrored' | 'works_total' | 'missing_positions' | 'missing_work_ids'>
): string {
	const out = [`${String(ps.mirrored)} of ${String(ps.works_total)} works mirrored`];
	const parts = ps.missing_positions;
	if (parts.length > 0) {
		out.push(`missing ${parts.length === 1 ? 'part' : 'parts'} ${parts.join(', ')}`);
	}
	const works = ps.missing_work_ids;
	if (works.length > 0) {
		out.push(`not fetched yet: ${works.length === 1 ? 'work' : 'works'} ${works.join(', ')}`);
	}
	return out.join('; ');
}

/** Requests made today, against the daily budget when there is one (0: none). */
export function requestsTodayText(p: Pick<DaemonPacer, 'day_count' | 'daily_budget'>): string {
	const today = p.day_count.toLocaleString();
	return p.daily_budget > 0 ? `${today} of a daily budget of ${p.daily_budget.toLocaleString()}` : today;
}

/** One job kind's row of the queue table: its count in each state. */
export interface QueueRow {
	kind: JobKind;
	counts: Record<JobState, number>;
}

/** The status page's job counts as a table: a row per kind, in the API's order (by kind). */
export function queueRows(jobs: StatusJobsItem[]): QueueRow[] {
	const rows: QueueRow[] = [];
	for (const j of jobs) {
		let row = rows.find((r) => r.kind === j.kind);
		if (row === undefined) {
			row = { kind: j.kind, counts: { queued: 0, running: 0, done: 0, failed: 0, cancelled: 0 } };
			rows.push(row);
		}
		row.counts[j.state] = j.count;
	}
	return rows;
}

/** A job's last error, "code: detail" as stored; "" when it has none. */
export function jobErrorText(code: JobErrorCode | undefined, detail: string | undefined): string {
	return [code, detail].filter((p) => p !== undefined && p !== '').join(': ');
}

const durationUnits: Record<string, number> = {
	h: 3_600_000,
	m: 60_000,
	s: 1000,
	ms: 1,
	us: 0.001,
	µs: 0.001,
	ns: 0.000_001
};

/**
 * Counts by value as one line, in the API's order: "4 ok, 1 not found". `name` defaults to the
 * value with its underscores as spaces; "None" when there are none.
 */
export function countsText<T extends { count: number }>(
	items: T[],
	value: (item: T) => string,
	name: (value: string) => string = (v) => v.replaceAll('_', ' ')
): string {
	if (items.length === 0) {
		return 'None';
	}
	return items.map((i) => `${i.count.toLocaleString()} ${name(value(i))}`).join(', ');
}

/** A Go duration string ("6h0m0s", "1.5s") in milliseconds, or undefined if it isn't one. */
export function parseDuration(d: Duration): number | undefined {
	// Sticky: each match starts where the last ended, so the matches cover d from its start.
	const re = /(\d+(?:\.\d+)?)(h|ms|m|s|us|µs|ns)/gy;
	let ms = 0;
	let end = 0;
	for (const m of d.matchAll(re)) {
		ms += Number(m[1]) * (durationUnits[m[2] ?? ''] ?? 0);
		end += m[0].length;
	}
	return end === 0 || end !== d.length ? undefined : ms;
}

/** A Go duration in words: "6 hours", "1 day 12 hours", "1.5 seconds"; as given if unparsable. */
export function durationText(d: Duration): string {
	const ms = parseDuration(d);
	if (ms === undefined) {
		return d;
	}
	if (ms < 60_000) {
		const s = Math.round(ms / 100) / 10;
		return `${String(s)} ${s === 1 ? 'second' : 'seconds'}`;
	}
	const parts: string[] = [];
	let rest = Math.round(ms / 1000);
	for (const [unit, secs] of [
		['day', 86_400],
		['hour', 3600],
		['minute', 60],
		['second', 1]
	] as const) {
		const n = Math.floor(rest / secs);
		rest -= n * secs;
		if (n > 0) {
			parts.push(`${String(n)} ${unit}${n === 1 ? '' : 's'}`);
		}
	}
	return parts.join(' ');
}

/** How long ago or from now a time is, in words ("3 hours ago", "in 5 minutes"). */
export function relativeTime(ts: Timestamp, now: number, locale?: string): string {
	const t = Date.parse(ts);
	if (Number.isNaN(t)) {
		return ts;
	}
	const secs = Math.round((t - now) / 1000);
	const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
	for (const [unit, size] of [
		['day', 86_400],
		['hour', 3600],
		['minute', 60]
	] as const) {
		if (Math.abs(secs) >= size) {
			return rtf.format(Math.round(secs / size), unit);
		}
	}
	return rtf.format(secs, 'second');
}

/** A size in bytes: "900 B", "52 kB", "1.2 MB" (powers of 1000). */
export function bytesText(n: number): string {
	const units = ['B', 'kB', 'MB', 'GB', 'TB'];
	let v = n;
	let i = 0;
	while (v >= 1000 && i < units.length - 1) {
		v /= 1000;
		i++;
	}
	const shown = i === 0 || v >= 10 ? Math.round(v) : Math.round(v * 10) / 10;
	return `${shown.toLocaleString()} ${units[i] ?? ''}`;
}
