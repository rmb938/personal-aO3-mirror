// Runs in headless Chromium (vite.config.ts, the browser project): anchors are measured from
// real layout, and the point of them is that they survive a reflow.

import { afterEach, describe, expect, it } from 'vitest';

import { anchorAt, blockSpan, resolveAnchor } from './anchor.ts';

let text: HTMLElement | undefined;

/** An element with inline `style` and children (synthetic lorem only), built without markup. */
function h(tag: string, style: string, ...children: (Node | string)[]): HTMLElement {
	const el = document.createElement(tag);
	el.style.cssText = style;
	el.append(...children);
	return el;
}

/** A chapter text of `children`, laid out `width` px wide. */
function chapterText(width: number, ...children: (Node | string)[]): HTMLElement {
	text?.remove();
	text = h('div', `width: ${String(width)}px; font: 16px/1.5 serif`, ...children);
	text.className = 'userstuff';
	document.body.append(text);
	return text;
}

afterEach(() => {
	text?.remove();
	text = undefined;
});

const words = (n: number) => 'lorem ipsum dolor sit amet '.repeat(n).trim();

/** Paragraphs of mixed lengths, a fixed-height block (an image's stand-in) and a heading. */
function mixed(): HTMLElement[] {
	return [
		h('p', '', words(40)),
		h('p', '', words(3)),
		h('div', 'height: 200px'),
		h('h3', '', 'Lorem'),
		h('p', '', words(60)),
		h('p', '', words(2)),
		h('p', '', words(80))
	];
}

/** The line `fraction` of the way down `el`'s box, relative to the viewport. */
function lineIn(el: Element, fraction: number): number {
	const box = el.getBoundingClientRect();
	return box.top + fraction * box.height;
}

/** The line `fraction` of the way down the span `el` anchors, as restoring a place puts it. */
function lineInSpan(el: Element, fraction: number): number {
	const span = blockSpan(el);
	return span.top + fraction * span.height;
}

describe('anchorAt', () => {
	it('names the same paragraph, at the same point in it, after the width changes', () => {
		const blocks = mixed();
		const body = chapterText(600, ...blocks);
		const target = blocks[4];
		if (target === undefined) {
			throw new Error('no target paragraph');
		}
		const anchor = anchorAt(body, lineInSpan(target, 0.25));
		expect(anchor).toEqual({ path: [4], fraction: 0.25 });

		const before = target.getBoundingClientRect().height;
		body.style.width = '300px';
		expect(target.getBoundingClientRect().height).toBeGreaterThan(before * 1.5);
		expect(resolveAnchor(body, anchor?.path ?? [])).toBe(target);
		// The line it gives back is in the same paragraph, the same share of the way down.
		expect(anchorAt(body, lineInSpan(target, anchor?.fraction ?? 0))).toEqual(anchor);
	});

	it('goes down into wrapper blocks, but not into inline elements', () => {
		const em = h('em', '', words(30));
		const inner = h('p', '', words(10), ' ', em);
		const body = chapterText(400, h('div', '', h('p', '', words(20)), inner));
		expect(anchorAt(body, lineIn(em, 0.5))?.path).toEqual([0, 1]);
		expect(anchorAt(body, lineInSpan(inner, 0.5))).toEqual({ path: [0, 1], fraction: 0.5 });
	});

	it('skips boxless children', () => {
		const inside = h('p', '', words(10));
		const body = chapterText(400, h('p', '', words(10)), h('span', 'display: contents', inside));
		// The paragraph inside display: contents is laid out but not reachable by index: the
		// line anchors at the end of the paragraph before it.
		expect(anchorAt(body, lineIn(inside, 0.5))).toEqual({ path: [0], fraction: 1 });
	});

	it('anchors a line between paragraphs to the one above, and gives the same line back', () => {
		const first = h('p', 'margin: 0 0 40px', words(10));
		const second = h('p', 'margin: 0', words(10));
		const body = chapterText(400, first, second);
		const box = first.getBoundingClientRect();
		const y = box.bottom + 20;
		const anchor = anchorAt(body, y);
		// The span runs to the next paragraph's top, so the gap is part of it.
		expect(blockSpan(first)).toEqual({ top: box.top, height: second.getBoundingClientRect().top - box.top });
		expect(anchor?.path).toEqual([0]);
		expect(anchor?.fraction).toBeLessThan(1);
		expect(lineInSpan(first, anchor?.fraction ?? 0)).toBeCloseTo(y, 0);
	});

	it('has no anchor for a line outside the text, or a text without blocks', () => {
		const body = chapterText(600, ...mixed());
		const box = body.getBoundingClientRect();
		expect(anchorAt(body, box.top - 1)).toBeUndefined();
		expect(anchorAt(body, box.bottom)).toBeUndefined();
		const plain = chapterText(600, words(50));
		expect(anchorAt(plain, lineIn(plain, 0.5))).toBeUndefined();
	});
});

describe('resolveAnchor', () => {
	it('gives nothing for a path the text no longer has', () => {
		const p = h('p', '', words(5));
		const body = chapterText(400, h('div', '', p));
		expect(resolveAnchor(body, [0, 0])).toBe(p);
		expect(resolveAnchor(body, [0, 1])).toBeUndefined();
		expect(resolveAnchor(body, [3])).toBeUndefined();
		expect(resolveAnchor(body, [])).toBeUndefined();
	});
});
