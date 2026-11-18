import { getWordSelectionRanges } from './selection';
import { findGlyphNear } from './touch-selection-handles.mjs';

// Touch text selection for mobile PDF views in 'reader' mode (PDFView's
// touchTextSelection option): the reader selects from its own glyph boxes instead of
// the WebView's native selection in the text layer. Selections are the reader's
// usual selection ranges, so everything downstream (selection popup, highlight and
// underline creation, copy, selections across pages) works as for a mouse.
//
// A long press on text selects the word under the finger (the nearest glyph within
// reach, so a press in a margin selects nothing); keeping the finger down and
// moving extends the selection word by word, as on Android.

// Android's default long-press timeout is 400-500 ms
const LONG_PRESS_DELAY = 450;
// Movement that cancels a pending long press (scrolling starts beyond this anyway)
const LONG_PRESS_SLOP = 8;
// How far from a glyph a long press may land and still mean it, CSS px
const LONG_PRESS_REACH = 12;

export class PDFTouchTextSelection {
	constructor(view) {
		this._view = view;
		this._win = view._iframeWindow;
		this._press = null;
		this._lastMove = null;
	}

	destroy() {
		this._cancelLongPress();
	}

	get _enabled() {
		return this._view._tool?.type === 'pointer';
	}

	// Called for every pointerdown before the view's own handling. Returns true if
	// the event was consumed
	handlePointerDown(event) {
		if (event.type !== 'pointerdown' || event.pointerType !== 'touch') {
			return false;
		}
		// A second finger means a pinch or a scroll, not a long press
		if (this._press) {
			this._cancelLongPress();
			return false;
		}
		if (!this._enabled || !event.isPrimary) {
			return false;
		}
		this._press = {
			pointerId: event.pointerId,
			x: event.clientX,
			y: event.clientY,
			timeout: this._win.setTimeout(() => this._handleLongPress(), LONG_PRESS_DELAY),
		};
		return false;
	}

	handlePointerMove(event) {
		if (event.pointerType === 'touch') {
			this._lastMove = {
				clientX: event.clientX,
				clientY: event.clientY,
				pointerId: event.pointerId,
				pointerType: event.pointerType,
			};
		}
		let press = this._press;
		if (press && event.pointerId === press.pointerId
				&& Math.hypot(event.clientX - press.x, event.clientY - press.y) > LONG_PRESS_SLOP) {
			this._cancelLongPress();
		}
	}

	handlePointerUp(event) {
		if (!this._press || event.pointerId === this._press.pointerId) {
			this._cancelLongPress();
		}
		this._lastMove = null;
	}

	// While auto-scroll moves the page under a finger that holds still, the
	// selection must keep following the finger: replay its last position
	handleScroll() {
		if (this._view.action?.touch && this._lastMove) {
			this._view._handlePointerMoveThrottled(this._lastMove);
		}
	}

	_cancelLongPress() {
		if (this._press) {
			this._win.clearTimeout(this._press.timeout);
			this._press = null;
		}
	}

	_handleLongPress() {
		let press = this._press;
		this._press = null;
		let view = this._view;
		// The press must still be the view's current one, over no annotation or
		// selection (those set another action), and the page must not be moving
		if (!press
				|| view._pointerDownTap?.pointerId !== press.pointerId
				|| view.action?.type !== 'none'
				|| view._scrolling) {
			return;
		}
		let position = view.pointerEventToPosition({ clientX: press.x, clientY: press.y });
		if (!position) {
			return;
		}
		let { pageIndex } = position;
		let chars = view._pdfPages[pageIndex]?.chars;
		if (!chars) {
			// Text not extracted yet; the next press will find it
			view._ensureBasicPageData(pageIndex);
			return;
		}
		let { scale } = this._win.PDFViewerApplication.pdfViewer._pages[pageIndex].viewport;
		let index = findGlyphNear(chars, position.rects[0].slice(0, 2), LONG_PRESS_REACH / scale);
		if (index < 0) {
			return;
		}
		let [x1, y1, x2, y2] = chars[index].rect;
		let x = (x1 + x2) / 2;
		let y = (y1 + y2) / 2;
		let glyphPosition = { pageIndex, rects: [[x, y, x, y]] };
		let selectionRanges = getWordSelectionRanges(view._pdfPages, glyphPosition, glyphPosition);
		if (!selectionRanges.length || selectionRanges[0].collapsed) {
			return;
		}
		view._clearPendingBackdropTap();
		view._selectionRanges = selectionRanges;
		// The view's selectText action extends by words as the finger moves, across
		// pages too, and shows the selection popup on release
		view.action = { type: 'selectText', mode: 'words', triggered: true, touch: true };
		view.pointerDownPosition = glyphPosition;
		view._onSetSelectionPopup();
		view._autoScroll.enable();
		view._render();
	}
}
