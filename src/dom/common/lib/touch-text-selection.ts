// Touch text selection in the DOM views (EPUB, snapshot) in 'reader' mode (the
// touchTextSelection option), as the PDF view does it (src/pdf/touch-text-selection.js):
// the reader makes the selection instead of the WebView, so it looks and behaves the same
// on every Android version. Before Android 9 the WebView's own handles have no magnifier,
// and nothing in the page can follow a drag of them.
//
// The selection itself is still the document's Selection, set by script, so everything
// downstream (selection popup, highlight and underline creation, copy) works as before.
// The WebView's long-press selection is stopped by cancelling its selectstart, which
// script selections don't fire. The reader selects at the WebView's own long press (the
// contextmenu that follows), not before: a selection already there when Chromium's long
// press comes is taken as the WebView's own, which then shows its handles and takes over
// the finger (pointercancel), so the drag that extends the selection never reaches the page.
//
// A long press on text selects the word under the finger (the nearest character within
// reach, so a press in a margin selects nothing); keeping the finger down and moving
// extends the selection word by word, as on Android. The end sticks to the word it is on
// until the finger leaves that word by a few pixels, so a finger that wobbles through a
// long press doesn't spill the selection onto the next word or line.
//
// The handles at the selection's ends are the overlay's (the teardrops a selected highlight
// gets, lib/touch-handles.ts), and so is their drag.

import { caretPositionFromPoint } from './range';
import { getWordBounds } from './word-bounds';

// If the WebView's long press (contextmenu) doesn't come: well after Android's long-press
// timeout (500 ms by default, up to 1.5 s with the accessibility setting)
const LONG_PRESS_FALLBACK_DELAY = 2000;
// Movement that cancels a pending long press (scrolling starts beyond this anyway)
const LONG_PRESS_SLOP = 8;
// How far from a character a long press may land and still mean it, CSS px
const LONG_PRESS_REACH = 12;
// How far a finger extending the selection may stray from the word the selection ends on
// and still keep it, CSS px
const WORD_STICKINESS = 6;
// How far from text that finger may be and still reach a word, CSS px: well beyond the
// long press's reach, since it is moving towards text it means
const EXTEND_REACH = 40;

export type TouchTextSelectionHost = {
	readonly doc: Document;

	/** The document's language (asked at selection time: EPUBs know it only once loaded). */
	lang(): string;

	/** Whether a long press may select now (the pointer tool, nothing else going on). */
	canSelect(event: PointerEvent): boolean;

	/** The selection was made or extended; the finger is still down at (clientX, clientY). */
	onExtend(clientX: number, clientY: number, range: Range): void;

	/** The finger that made the selection lifted (or the press was cancelled). */
	onExtendEnd(): void;
};

type Press = {
	pointerId: number;
	x: number;
	y: number;
	timeout: number;
};

type Extend = {
	pointerId: number;
	// The word the long press selected: the selection always keeps all of it
	anchor: Range;
	// The word the selection's moving end is on
	focus: Range;
};

export class DOMTouchTextSelection {
	private _host: TouchTextSelectionHost;

	private _press: Press | null = null;

	private _extend: Extend | null = null;

	// Pointers that made a long press: their pointerup is no tap
	private _consumed = new Set<number>();

	// Touches that are down: the WebView's own selection is refused until they lift
	private _touches = new Set<number>();

	constructor(host: TouchTextSelectionHost) {
		this._host = host;
	}

	get extending(): boolean {
		return !!this._extend;
	}

	destroy() {
		this._cancelPress();
		this._extend = null;
	}

	/** selectstart, capturing: the WebView's long-press word selection. */
	handleSelectStart(event: Event) {
		if (this._touches.size) {
			event.preventDefault();
		}
	}

	handlePointerDown(event: PointerEvent) {
		if (!isTouch(event)) {
			return;
		}
		// A primary pointer is the first touch down, so any other still listed lifted unseen
		if (event.isPrimary) {
			this._touches.clear();
		}
		this._touches.add(event.pointerId);
		this._consumed.delete(event.pointerId);
		// A second finger means a pinch or a scroll, not a long press
		if (this._press || !event.isPrimary) {
			this._cancelPress();
			return;
		}
		if (!this._host.canSelect(event)
				|| (event.composedPath()[0] as Element).closest?.('.annotation-container')) {
			return;
		}
		let win = this._host.doc.defaultView!;
		this._press = {
			pointerId: event.pointerId,
			x: event.clientX,
			y: event.clientY,
			timeout: win.setTimeout(() => this._handleLongPress(), LONG_PRESS_FALLBACK_DELAY),
		};
	}

	/** Returns true if the move extends the selection (the view shouldn't scroll for it). */
	handlePointerMove(event: PointerEvent): boolean {
		let press = this._press;
		if (press && event.pointerId === press.pointerId
				&& Math.hypot(event.clientX - press.x, event.clientY - press.y) > LONG_PRESS_SLOP) {
			this._cancelPress();
		}
		let extend = this._extend;
		if (!extend || event.pointerId !== extend.pointerId) {
			return false;
		}
		this._extendTo(extend, event.clientX, event.clientY);
		return true;
	}

	/**
	 * pointerup and pointercancel, capturing: the annotation layer stops a tap's pointerup on a
	 * highlight, and a touch missed here would refuse every later tap's selection change (the tap
	 * that should clear the selection)
	 */
	handlePointerUp(event: PointerEvent) {
		this._touches.delete(event.pointerId);
		if (this._press?.pointerId === event.pointerId) {
			this._cancelPress();
		}
		if (this._extend?.pointerId === event.pointerId) {
			this._extend = null;
			this._host.onExtendEnd();
		}
	}

	/**
	 * contextmenu: the WebView's long press. Selects the word under a press that's still
	 * waiting; returns true if it did (the event is cancelled then).
	 */
	handleContextMenu(event: MouseEvent): boolean {
		if (!this._press) {
			return false;
		}
		this._handleLongPress();
		if (this._extend) {
			event.preventDefault();
			return true;
		}
		return false;
	}

	/** Something else took this press (a long press on a link under a highlight). */
	cancelPress() {
		this._cancelPress();
	}

	/** Whether this pointer made a long press (so its pointerup is no tap). */
	consumed(pointerId: number): boolean {
		return this._consumed.has(pointerId);
	}

	private _cancelPress() {
		if (this._press) {
			this._host.doc.defaultView!.clearTimeout(this._press.timeout);
			this._press = null;
		}
	}

	private _handleLongPress() {
		let press = this._press;
		this._press = null;
		if (!press) {
			return;
		}
		// A long press is no tap, whether or not it finds a word
		this._consumed.add(press.pointerId);
		let word = getWordAt(this._host.doc, press.x, press.y, LONG_PRESS_REACH, this._host.lang());
		if (!word) {
			return;
		}
		this._extend = { pointerId: press.pointerId, anchor: word, focus: word };
		let selection = this._host.doc.getSelection()!;
		selection.removeAllRanges();
		selection.addRange(word.cloneRange());
		this._host.onExtend(press.x, press.y, word);
	}

	private _extendTo(extend: Extend, x: number, y: number) {
		if (!rangeNearPoint(extend.focus, x, y, WORD_STICKINESS)) {
			let word = getWordAt(this._host.doc, x, y, EXTEND_REACH, this._host.lang());
			if (word && !sameRange(word, extend.focus)) {
				extend.focus = word;
				let { anchor } = extend;
				let selection = this._host.doc.getSelection()!;
				if (word.compareBoundaryPoints(Range.START_TO_START, anchor) < 0) {
					// Backward: the selection ends where the anchor word does and runs back to
					// the start of the word under the finger
					selection.setBaseAndExtent(anchor.endContainer, anchor.endOffset,
						word.startContainer, word.startOffset);
				}
				else {
					selection.setBaseAndExtent(anchor.startContainer, anchor.startOffset,
						word.endContainer, word.endOffset);
				}
			}
		}
		let selection = this._host.doc.getSelection()!;
		if (selection.rangeCount) {
			this._host.onExtend(x, y, selection.getRangeAt(0));
		}
	}
}

/**
 * A finger. Chromium gives an empty pointerType for a contact of unknown tool type, which is
 * what Android 7's `input` command makes (the emulator tests); a stylus is 'pen'.
 */
function isTouch(event: PointerEvent): boolean {
	return event.pointerType === 'touch' || event.pointerType === '';
}

/**
 * The word at (x, y), client coordinates: the word holding the character nearest the point,
 * if that character is within [reach] CSS px of it; a lone character for punctuation and
 * other text that isn't a word. Null over a margin, an image, or whitespace.
 */
export function getWordAt(doc: Document, x: number, y: number, reach: number, lang: string): Range | null {
	let pos = caretPositionFromPoint(doc, x, y);
	if (!pos || pos.offsetNode.nodeType !== Node.TEXT_NODE
			|| (pos.offsetNode.parentElement?.closest('svg'))) {
		return null;
	}
	let node = pos.offsetNode as Text;
	let text = node.data;
	// The caret sits between two characters: take the one the point is over, else the nearer
	let index = -1;
	let best = Infinity;
	for (let i of [pos.offset - 1, pos.offset]) {
		if (i < 0 || i >= text.length) {
			continue;
		}
		let distance = distanceToRange(charRange(doc, node, i), x, y);
		if (distance < best) {
			best = distance;
			index = i;
		}
	}
	if (index < 0 || best > reach || /\s/.test(text[index])) {
		return null;
	}
	let [start, end] = getWordBounds(text, index, lang);
	let range = doc.createRange();
	range.setStart(node, start);
	range.setEnd(node, end);
	return range;
}

function charRange(doc: Document, node: Text, index: number): Range {
	let range = doc.createRange();
	range.setStart(node, index);
	range.setEnd(node, index + 1);
	return range;
}

function distanceToRange(range: Range, x: number, y: number): number {
	let best = Infinity;
	for (let rect of range.getClientRects()) {
		let dx = Math.max(rect.left - x, 0, x - rect.right);
		let dy = Math.max(rect.top - y, 0, y - rect.bottom);
		best = Math.min(best, Math.hypot(dx, dy));
	}
	return best;
}

function rangeNearPoint(range: Range, x: number, y: number, margin: number): boolean {
	return distanceToRange(range, x, y) <= margin;
}

function sameRange(a: Range, b: Range): boolean {
	return a.startContainer === b.startContainer && a.startOffset === b.startOffset
		&& a.endContainer === b.endContainer && a.endOffset === b.endOffset;
}
