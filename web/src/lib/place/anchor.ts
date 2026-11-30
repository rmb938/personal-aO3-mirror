// A saved place's anchor in the chapter text (docs/part4-ui.md stage 9b): which block of the
// text was at the top of the screen, as a path of child indices from the text element, and how
// far into that block. The work's HTML is the same at any reading width or text size, so the
// path names the same paragraph after either changes; only the fraction within it can drift,
// by part of one paragraph. A fraction of the whole chapter drifts more, since images, headings
// and short paragraphs don't reflow in step with the text. Indices only, never content.

import { type Anchor, maxAnchorDepth, roundFraction } from './places.ts';

/** Whether `el` lays out as a block (a paragraph, a div, a list item), not inline or boxless. */
function isBlock(el: Element): boolean {
	const display = getComputedStyle(el).display;
	return display !== 'none' && display !== 'contents' && !display.startsWith('inline');
}

/** Whether `el` is a block with a box: one an anchor can name. */
function isAnchorable(el: Element): boolean {
	return isBlock(el) && el.getBoundingClientRect().height > 0;
}

/**
 * The span of the page a block anchors: from its top to the next block's top, so the margin
 * below it (between two paragraphs) is its own and a line there is placed exactly; the last
 * block's span ends at its bottom. Saving and restoring both measure the fraction of this.
 */
export function blockSpan(el: Element): { top: number; height: number } {
	const box = el.getBoundingClientRect();
	let next = el.nextElementSibling;
	while (next !== null && !isAnchorable(next)) {
		next = next.nextElementSibling;
	}
	const bottom = next === null ? box.bottom : Math.max(box.bottom, next.getBoundingClientRect().top);
	return { top: box.top, height: bottom - box.top };
}

/**
 * The anchor of the line `y` (relative to the viewport) in `text`, the chapter's text element:
 * at each level the last block child starting at or above the line, going down while the line
 * is inside it. Undefined when the line isn't inside the text (it is in the chapter's heading,
 * summary, notes or end notes), or the text has no blocks.
 */
export function anchorAt(text: Element, y: number): Anchor | undefined {
	const outer = text.getBoundingClientRect();
	if (y < outer.top || y >= outer.bottom) {
		return undefined;
	}
	const path: number[] = [];
	let el: Element = text;
	while (path.length < maxAnchorDepth) {
		let found: { index: number; el: Element } | undefined;
		for (const [index, child] of [...el.children].entries()) {
			if (isAnchorable(child) && child.getBoundingClientRect().top <= y) {
				found = { index, el: child };
			}
		}
		if (found === undefined) {
			break;
		}
		path.push(found.index);
		el = found.el;
		if (y >= el.getBoundingClientRect().bottom) {
			break; // in the gap below this block, which is part of its span
		}
	}
	if (path.length === 0) {
		return undefined;
	}
	const span = blockSpan(el);
	const fraction = Math.min(1, Math.max(0, (y - span.top) / span.height));
	return { path, fraction: roundFraction(fraction) };
}

/** The element `path` names in `text`, or undefined when the text no longer has it. */
export function resolveAnchor(text: Element, path: readonly number[]): Element | undefined {
	let el: Element = text;
	for (const index of path) {
		const child = el.children[index];
		if (child === undefined) {
			return undefined;
		}
		el = child;
	}
	return el === text ? undefined : el;
}
