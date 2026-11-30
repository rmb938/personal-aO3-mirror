import { runInNewContext } from 'node:vm';

import { describe, expect, it } from 'vitest';

// The boot script's source as a string, inlined by Vite (it is served as is, never bundled).
import bootSource from './settings-boot.js?raw';

import {
	applySettings,
	defaults,
	parseSettings,
	type Settings,
	serializeSettings,
	stepTextSize,
	storageKey
} from './settings.ts';

describe('parseSettings', () => {
	it('gives the defaults for nothing stored or anything unreadable', () => {
		for (const raw of [null, '', 'not json', '"dark"', '[]', 'null', '42']) {
			expect(parseSettings(raw)).toEqual(defaults);
		}
	});

	it('keeps known values and defaults each unknown one', () => {
		expect(parseSettings('{"theme":"dark","textSize":"130","readingWidth":"wide"}')).toEqual({
			theme: 'dark',
			textSize: '130',
			readingWidth: 'wide'
		});
		expect(parseSettings('{"theme":"sepia","textSize":130,"readingWidth":"full","extra":"x"}')).toEqual({
			theme: 'system',
			textSize: '100',
			readingWidth: 'full'
		});
	});

	it('reads back what serializeSettings stores, and nothing more', () => {
		const s = { theme: 'light', textSize: '85', readingWidth: 'narrow', extra: 'x' } as Settings;
		const raw = serializeSettings(s);
		expect(JSON.parse(raw)).toEqual({ theme: 'light', textSize: '85', readingWidth: 'narrow' });
		expect(parseSettings(raw)).toEqual({ theme: 'light', textSize: '85', readingWidth: 'narrow' });
	});
});

describe('stepTextSize', () => {
	it('steps between sizes and stops at either end', () => {
		expect(stepTextSize('100', 1)).toBe('115');
		expect(stepTextSize('100', -1)).toBe('85');
		expect(stepTextSize('85', -1)).toBeUndefined();
		expect(stepTextSize('175', 1)).toBeUndefined();
	});
});

/** A stand-in <html>: dataset is all either side touches. */
function fakeRoot(): HTMLElement {
	return { dataset: {} } as HTMLElement;
}

/** Runs settings-boot.js with `raw` stored, and returns the <html> it set. */
function boot(raw: string | null): HTMLElement {
	const root = fakeRoot();
	runInNewContext(bootSource, {
		document: { documentElement: root },
		localStorage: { getItem: (key: string) => (key === storageKey ? raw : null) }
	});
	return root;
}

describe('settings-boot.js', () => {
	it('sets what applySettings sets, from what serializeSettings stores', () => {
		const s: Settings = { theme: 'dark', textSize: '150', readingWidth: 'full' };
		const want = fakeRoot();
		applySettings(want, s);
		expect(boot(serializeSettings(s)).dataset).toEqual(want.dataset);
	});

	it('sets nothing for nothing stored, or anything unreadable', () => {
		for (const raw of [null, 'not json', '"dark"', 'null']) {
			expect(boot(raw).dataset).toEqual({});
		}
	});

	it('copies only short lowercase tokens', () => {
		const raw = JSON.stringify({ theme: 'dark" onload="x', textSize: 130, readingWidth: 'a'.repeat(13), other: 'x' });
		expect(boot(raw).dataset).toEqual({});
	});
});
