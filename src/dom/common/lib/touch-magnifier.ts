// A loupe for touch range drags in the DOM views ('reader' touchTextSelection): while a
// finger drags a highlight's or underline's handle, a magnified copy of the text at the
// drag point shows above it, so the finger doesn't hide where the range ends. Size, zoom
// and placement are the PDF view's (src/pdf/touch-magnifier-geometry.mjs).
//
// The PDF loupe copies the page canvases; a DOM page has none. This one clones the
// content once when the drag starts and, as the drag goes, only moves and scales the
// copy (a transform: no layout). The clone sits in the same document, so the book's and
// the reader's styles apply to it, except rules that reach it through the original's
// place in the tree (`body > .sections`): those are copied as inline styles from the
// original's computed style, for the root and its direct children. Children off screen
// are copied as empty boxes of the same size, so a long scrolled book isn't cloned
// whole. Annotations are drawn in a shadow root, which cloning doesn't copy: the dragged
// range is drawn on top in its colour.

import {
	getMagnifierPlacement,
	getMagnifierZoom,
	HEIGHT,
	WIDTH,
} from '../../../pdf/touch-magnifier-geometry.mjs';
import { splitRangeToTextNodes } from './range';

export type MagnifierRect = { left: number; top: number; right: number; bottom: number };

export class DOMTouchMagnifier {
	private _doc: Document;

	private _root: HTMLElement | null = null;

	private _clone: HTMLElement | null = null;

	private _rectLayer: HTMLElement | null = null;

	private _source: HTMLElement | null = null;

	constructor(doc: Document) {
		this._doc = doc;
	}

	/** Whether a copy is up (between [start] and [stop]). */
	get started(): boolean {
		return !!this._root;
	}

	/** Copies [content] as it is laid out now into the loupe (hidden until [show]). */
	start(content: HTMLElement) {
		this.stop();
		let doc = this._doc;
		let win = doc.defaultView!;
		let root = doc.createElement('div');
		root.className = 'touch-magnifier';
		root.setAttribute('aria-hidden', 'true');
		root.inert = true;
		root.style.cssText = 'position: fixed !important; z-index: 2147483647 !important;'
			+ 'pointer-events: none !important; user-select: none !important;'
			+ `width: ${WIDTH}px !important; height: ${HEIGHT}px !important;`
			+ `border-radius: ${HEIGHT / 2}px !important; overflow: hidden !important;`
			+ 'box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35) !important; margin: 0 !important;'
			+ 'padding: 0 !important; display: none;'
			+ `background: ${pageBackground(win)} !important;`;

		let clone = cloneLaidOut(content, win, getTextZoom(doc));
		clone.style.setProperty('position', 'absolute', 'important');
		clone.style.setProperty('left', '0', 'important');
		clone.style.setProperty('top', '0', 'important');
		clone.style.setProperty('margin', '0', 'important');
		clone.style.setProperty('transform-origin', '0 0', 'important');
		clone.style.setProperty('will-change', 'transform', 'important');
		clone.style.setProperty('pointer-events', 'none', 'important');

		let rectLayer = doc.createElement('div');
		rectLayer.style.cssText = 'position: absolute !important; inset: 0 !important;';

		root.append(clone, rectLayer);
		doc.body.append(root);
		this._root = root;
		this._clone = clone;
		this._rectLayer = rectLayer;
		this._source = content;
	}

	/**
	 * point: what to magnify (the drag's aim), client coordinates; line: the line there;
	 * fingerY: the finger; range: the range the drag makes, drawn in [color].
	 */
	show({ point, line, fingerY, range, color }: {
		point: { x: number; y: number };
		line: { top: number; bottom: number };
		fingerY: number;
		range: Range;
		color: string;
	}) {
		let root = this._root;
		let clone = this._clone;
		let source = this._source;
		if (!root || !clone || !source || !this._rectLayer) {
			return;
		}
		let zoom = getMagnifierZoom(line.bottom - line.top);
		let placement = getMagnifierPlacement({
			x: point.x,
			lineTop: line.top,
			lineBottom: line.bottom,
			fingerY,
			viewportWidth: this._doc.defaultView!.innerWidth,
		});
		// Client coordinates -> loupe coordinates, with the drag point at the centre. The
		// original's rect now, not at the start: the content may have scrolled or turned
		// a page since
		let toLoupeX = (x: number) => WIDTH / 2 + (x - point.x) * zoom;
		let toLoupeY = (y: number) => HEIGHT / 2 + (y - point.y) * zoom;
		let origin = source.getBoundingClientRect();
		clone.style.setProperty('transform',
			`translate(${toLoupeX(origin.left)}px, ${toLoupeY(origin.top)}px) scale(${zoom})`, 'important');

		let shown = getMagnifiedRects(range, point, zoom).map((rect) => {
			let div = this._doc.createElement('div');
			div.style.cssText = 'position: absolute !important; opacity: 0.4 !important;'
				+ `background: ${color} !important;`
				+ `left: ${toLoupeX(rect.left)}px !important; top: ${toLoupeY(rect.top)}px !important;`
				+ `width: ${(rect.right - rect.left) * zoom}px !important;`
				+ `height: ${(rect.bottom - rect.top) * zoom}px !important;`;
			return div;
		});
		this._rectLayer.replaceChildren(...shown);

		root.style.left = placement.left + 'px';
		root.style.top = placement.top + 'px';
		root.style.display = 'block';
	}

	stop() {
		this._root?.remove();
		this._root = null;
		this._clone = null;
		this._rectLayer = null;
		this._source = null;
	}
}

/**
 * The line of the end a drag at [y] moves: of [range]'s first and last text rects (client
 * coordinates), the one nearer [y]; null if the range has none. The aim follows the finger
 * and can sit between two lines (more so at a larger text size, where the gap grows), while
 * the range's end snaps to text: the loupe centres on this line, not on the aim.
 */
export function getDraggedLine(range: Range, y: number): MagnifierRect | null {
	let first: MagnifierRect | null = null;
	let last: MagnifierRect | null = null;
	for (let textRange of splitRangeToTextNodes(range)) {
		for (let rect of textRange.getClientRects()) {
			if (rect.width) {
				first ??= rect;
				last = rect;
			}
		}
	}
	if (!first || !last) {
		return null;
	}
	let distance = (rect: MagnifierRect) => Math.abs((rect.top + rect.bottom) / 2 - y);
	return distance(last) <= distance(first) ? last : first;
}

/** [range]'s text rects that fall in the loupe around [point] at [zoom]. */
function getMagnifiedRects(range: Range, point: { x: number; y: number }, zoom: number): MagnifierRect[] {
	let halfWidth = WIDTH / 2 / zoom;
	let halfHeight = HEIGHT / 2 / zoom;
	let rects = [];
	for (let textRange of splitRangeToTextNodes(range)) {
		for (let rect of textRange.getClientRects()) {
			if (rect.width && rect.right > point.x - halfWidth && rect.left < point.x + halfWidth
					&& rect.bottom > point.y - halfHeight && rect.top < point.y + halfHeight) {
				rects.push(rect);
			}
		}
	}
	return rects;
}

/** [source] and its contents, each direct child keeping its laid-out style (see top). */
function cloneLaidOut(source: HTMLElement, win: Window, textZoom: number): HTMLElement {
	let clone = source.cloneNode(false) as HTMLElement;
	copyComputedStyle(source, clone, win, textZoom);
	clone.removeAttribute('hidden');
	for (let child of source.children) {
		// Elements of the iframe's realm: no instanceof against this window's classes
		if (!(child as HTMLElement).style || win.getComputedStyle(child).display === 'none') {
			continue;
		}
		let rect = child.getBoundingClientRect();
		let onScreen = rect.bottom > 0 && rect.top < win.innerHeight
			&& rect.right > 0 && rect.left < win.innerWidth;
		let copy = child.cloneNode(onScreen) as HTMLElement;
		copyComputedStyle(child, copy, win, textZoom);
		clone.append(copy);
	}
	return clone;
}

// Properties that shape the layout but that older Chromium leaves out when it enumerates a
// computed style (Chrome 113: `contain`, without which a section's first margin collapses
// out of it and the copy sits a line off), and the reader's custom properties set on
// `.sections` (custom properties aren't enumerated at all)
const UNLISTED_PROPERTIES = [
	'contain',
	'content-visibility',
	'column-fill',
	'font-size-adjust',
	'text-wrap',
	'white-space-collapse',
	'--media-max-width',
];

function copyComputedStyle(from: Element, to: HTMLElement, win: Window, textZoom: number) {
	let computed = win.getComputedStyle(from);
	for (let i = 0; i < computed.length; i++) {
		let name = computed[i];
		let value = computed.getPropertyValue(name);
		if (name === 'font-size' && textZoom !== 1) {
			value = parseFloat(value) / textZoom + 'px';
		}
		to.style.setProperty(name, value, 'important');
	}
	for (let name of UNLISTED_PROPERTIES) {
		let value = computed.getPropertyValue(name);
		if (value) {
			to.style.setProperty(name, value, 'important');
		}
	}
}

/**
 * The browser's text zoom: Android's font size setting reaches the WebView as one, and
 * Chromium applies it to every specified font size, so a computed size copied back as px
 * is zoomed twice (at 115%, the loupe's text came out 1.15x the page's: other lines, other
 * words). 1 where there's none.
 */
function getTextZoom(doc: Document): number {
	let probe = doc.createElement('span');
	probe.style.cssText = 'position: absolute !important; visibility: hidden !important;'
		+ 'font-size: 100px !important; zoom: 1 !important;';
	doc.body.append(probe);
	let size = parseFloat(doc.defaultView!.getComputedStyle(probe).fontSize);
	probe.remove();
	return size > 0 ? size / 100 : 1;
}

function pageBackground(win: Window): string {
	for (let element of [win.document.body, win.document.documentElement]) {
		let color = win.getComputedStyle(element).backgroundColor;
		if (color && color !== 'transparent' && color !== 'rgba(0, 0, 0, 0)') {
			return color;
		}
	}
	return '#fff';
}
