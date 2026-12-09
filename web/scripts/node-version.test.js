// The Node version is written in three places, and no update bot moves them together:
// .node-version (fnm and CI run this), engines.node and @types/node in package.json. Their majors
// must match, so types never describe a Node the UI doesn't run on (docs/part4-ui.md, "Build").
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import pkg from '../package.json' with { type: 'json' };

/** @param {string} rel a path relative to this file */
function read(rel) {
	return readFileSync(new URL(rel, import.meta.url), 'utf8');
}

/**
 * The major version at the start of a version or a `>=` range.
 * @param {string} what where it came from, for the error
 * @param {string} version
 */
function major(what, version) {
	const m = /^(?:>=)?\s*v?(\d+)\./.exec(version.trim());
	if (!m) throw new Error(`${what}: no major version in ${JSON.stringify(version)}`);
	return Number(m[1]);
}

describe('Node version', () => {
	it('has the same major in .node-version, engines.node and @types/node', () => {
		const want = major('.node-version', read('../../.node-version'));
		expect(major('engines.node', pkg.engines.node), 'engines.node').toBe(want);
		expect(major('@types/node', pkg.devDependencies['@types/node']), '@types/node').toBe(want);
	});
});
