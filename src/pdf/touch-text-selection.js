import { getRectRotationOnText, getSelectionRanges, getWordSelectionRanges } from './selection';
import { findGlyphNear, getHandle, hitTestHandles } from './touch-selection-handles.mjs';

// Touch text selection for mobile PDF views in 'reader' mode (PDFView's
// touchTextSelection option): the reader selects from its own glyph boxes instead of
// the WebView's native selection in the text layer. Selections are the reader's
// usual selection ranges, so everything downstream (selection popup, highlight and
// underline creation, copy, selections across pages) works as for a mouse.
//
// A long press on text selects the word under the finger (the nearest glyph within
// reach, so a press in a margin selects nothing); keeping the finger down and
// moving extends the selection word by word, as on Android.
//
// The selection has a handle at each end, drawn by the page overlay from the same
// glyph rects as the selection itself. Dragging one moves that end: the drag keeps the
// finger's offset from the handle (so the finger doesn't cover the text it moves
// over), picks the caret before or after a glyph by which half it is over, and can
// cross onto other pages.

// Android's default long-press timeout is 400-500 ms
const LONG_PRESS_DELAY = 450;
// Movement that cancels a pending long press (scrolling starts beyond this anyway)
const LONG_PRESS_SLOP = 8;
// How far from a glyph a long press may land and still mean it, CSS px
const LONG_PRESS_REACH = 12;
// Quiet time after which a scroll counts as over
const SCROLL_SETTLE_DELAY = 250;

export class PDFTouchTextSelection {
	constructor(view) {
		this._view = view;
		this._win = view._iframeWindow;
		this._press = null;
		this._lastMove = null;
	}

	destroy() {
		this._cancelLongPress();
		this._win.clearTimeout(this._scrollEndTimeout);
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
		if (this._startHandleDrag(event)) {
			return true;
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

	handleScroll() {
		let view = this._view;
		// While auto-scroll moves the page under a finger that holds still, the
		// selection must keep following the finger: replay its last position
		if (view.action?.touch) {
			if (this._lastMove) {
				view._handlePointerMoveThrottled(this._lastMove);
			}
			return;
		}
		// The selection popup is placed once, in screen coordinates, so it would
		// stay behind while the page scrolls away under it. Hide it during the
		// scroll and bring it back when the scroll settles, as Android does with
		// its selection toolbar, if the selection is still on screen
		if (!this._enabled || view._isSelectionCollapsed()) {
			return;
		}
		if (!this._popupHiddenForScroll) {
			this._popupHiddenForScroll = true;
			view._onSetSelectionPopup();
		}
		this._win.clearTimeout(this._scrollEndTimeout);
		this._scrollEndTimeout = this._win.setTimeout(() => {
			this._popupHiddenForScroll = false;
			if (view._destroyed || view.action?.touch || view._isSelectionCollapsed()) {
				return;
			}
			let range = view._selectionRanges.find(x => !x.collapsed);
			let [x1, y1, x2, y2] = view.getClientRectForPopup(range.position);
			if (x2 > 0 && y2 > 0 && x1 < this._win.innerWidth && y1 < this._win.innerHeight) {
				view._setSelectionRanges(view._selectionRanges);
			}
		}, SCROLL_SETTLE_DELAY);
	}

	// Selection handles as drawn on page `pageIndex`, or on every page if omitted.
	// Page view coordinates (CSS px within the page div).
	getHandles(pageIndex) {
		let view = this._view;
		if (!this._enabled) {
			return [];
		}
		let ranges = view._selectionRanges.filter(range => !range.collapsed);
		if (!ranges.length) {
			return [];
		}
		let handles = [];
		let first = ranges[0];
		let last = ranges.at(-1);
		for (let [which, range, rect] of [
			['start', first, first.position.rects[0]],
			['end', last, last.position.rects.at(-1)],
		]) {
			let page = range.position.pageIndex;
			if (!rect || pageIndex !== undefined && page !== pageIndex) {
				continue;
			}
			let handle = this._getHandle(page, rect, which);
			if (handle) {
				handles.push({ ...handle, pageIndex: page, kind: 'selection' });
			}
		}
		return handles;
	}

	_getHandle(pageIndex, pdfRect, which) {
		let originalPage = this._win.PDFViewerApplication.pdfViewer._pages[pageIndex];
		let chars = this._view._pdfPages[pageIndex]?.chars;
		if (!originalPage?.viewport || !chars) {
			return null;
		}
		let [x1, y1, x2, y2] = originalPage.viewport.convertToViewportRectangle(pdfRect);
		let rect = [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)];
		let rotation = getRectRotationOnText(chars, pdfRect) + this._view.getViewportRotation(pageIndex);
		return getHandle(rect, rotation, which);
	}

	// Client coordinates of a point in page view coordinates
	_pageToClient(pageIndex, [x, y]) {
		let rect = this._win.PDFViewerApplication.pdfViewer._pages[pageIndex].div.getBoundingClientRect();
		return [rect.left + x, rect.top + y];
	}

	_hitHandle(event) {
		let point = [event.clientX, event.clientY];
		// Hit test in client coordinates: handles of different pages compete
		let handles = this.getHandles().map((handle) => {
			let toClient = p => this._pageToClient(handle.pageIndex, p);
			return { ...handle, center: toClient(handle.center), target: toClient(handle.target) };
		});
		return hitTestHandles(handles, point);
	}

	_startHandleDrag(event) {
		let handle = this._hitHandle(event);
		if (!handle) {
			return false;
		}
		let view = this._view;
		let ranges = view._selectionRanges.filter(range => !range.collapsed);
		let first = ranges[0];
		let last = ranges.at(-1);
		let start = {
			pageIndex: first.position.pageIndex,
			offset: Math.min(first.anchorOffset, first.headOffset),
		};
		let end = {
			pageIndex: last.position.pageIndex,
			offset: Math.max(last.anchorOffset, last.headOffset),
		};
		// The dragged end becomes the head, the other end the anchor
		let [anchor, head] = handle.which === 'start' ? [end, start] : [start, end];
		let selectionRanges = getSelectionRanges(view._pdfPages, anchor, head);
		if (!selectionRanges.length || selectionRanges[0].collapsed) {
			return false;
		}
		view._clearPendingBackdropTap();
		view._selectionRanges = selectionRanges;
		view.action = {
			type: 'selectText',
			mode: 'chars',
			triggered: true,
			touch: true,
			// Added to the finger's position on every move: where the drag aims
			offset: [handle.target[0] - event.clientX, handle.target[1] - event.clientY],
		};
		view.pointerDownPosition = view.pointerEventToPosition({ clientX: handle.target[0], clientY: handle.target[1] })
			|| { pageIndex: handle.pageIndex, rects: [[0, 0, 0, 0]] };
		view._pointerDownTriggered = true;
		view._pointerDownTap = {
			x: event.clientX,
			y: event.clientY,
			button: 0,
			pointerId: event.pointerId,
			pointerType: event.pointerType,
			inViewerContainer: true,
			hadSelection: true,
			doubleTap: false,
		};
		// The popup would sit over the text being selected; it comes back on release
		view._onSetSelectionPopup();
		try {
			event.target.setPointerCapture(event.pointerId);
		}
		catch (e) {
			// The target can be gone after a re-render; moves still arrive
		}
		view._autoScroll.enable();
		view._render();
		return true;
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
