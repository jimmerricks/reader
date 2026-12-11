import {
	getRectRotationOnText,
	getReversedSelectionRanges,
	getSelectionRanges,
	getSelectionRangesByPosition,
} from './selection';
import {
	findGlyphNear,
	getHandle,
	getWordAround,
	getWordSpan,
	hitTestHandles,
	isNearWord,
} from './touch-selection-handles.mjs';
import { TouchMagnifier } from './touch-magnifier';
import { SELECTION_COLOR } from '../common/defines';

// Touch text selection for mobile PDF views in 'reader' mode (PDFView's
// touchTextSelection option): the reader selects from its own glyph boxes instead of
// the WebView's native selection in the text layer. Selections are the reader's
// usual selection ranges, so everything downstream (selection popup, highlight and
// underline creation, copy, selections across pages) works as for a mouse.
//
// A long press on text selects the word under the finger (the nearest glyph within
// reach, so a press in a margin selects nothing); keeping the finger down and
// moving extends the selection word by word, as on Android. The end sticks to the word
// it is on until the finger leaves that word by a few screen pixels, so a finger that
// wobbles (as every finger does through a long press) doesn't spill the selection onto
// the next word or line. Reach and stickiness are in screen pixels, whatever the zoom.
//
// The selection has a handle at each end, drawn by the page overlay from the same
// glyph rects as the selection itself. Dragging one moves that end: the drag keeps the
// finger's offset from the handle (so the finger doesn't cover the text it moves
// over), picks the caret before or after a glyph by which half it is over, and can
// cross onto other pages.
//
// A selected highlight or underline gets the same handles, in its colour, in place of
// the reader's 2 px range grippers (a mouse target): dragging one changes the
// annotation's range through the view's updateAnnotationRange action.
//
// During any of these drags a magnifier above the finger shows the text at the drag
// point (touch-magnifier.js).

// Android's default long-press timeout is 400-500 ms
const LONG_PRESS_DELAY = 450;
// Movement that cancels a pending long press (scrolling starts beyond this anyway)
const LONG_PRESS_SLOP = 8;
// How far from a glyph a long press may land and still mean it, CSS px
const LONG_PRESS_REACH = 12;
// Quiet time after which a scroll counts as over
const SCROLL_SETTLE_DELAY = 250;
// How far from the drag point the magnifier looks for the line it shows, CSS px
const MAGNIFIER_REACH = 40;
// How far a finger extending a long-press selection may stray from the word the
// selection ends on and still keep it, CSS px
const WORD_STICKINESS = 6;
// How far from text that finger may be and still reach a word, CSS px: well beyond the
// long press's reach, since it is moving towards text it means
const EXTEND_REACH = 40;

export class PDFTouchTextSelection {
	constructor(view) {
		this._view = view;
		this._win = view._iframeWindow;
		this._press = null;
		this._lastMove = null;
		this._magnifier = new TouchMagnifier(this._win);
	}

	destroy() {
		this._cancelLongPress();
		this._win.clearTimeout(this._scrollEndTimeout);
		this._magnifier.destroy();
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
		this._magnifier.hide();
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
			// Shows the popup again if any of the selection is on screen
			view._setSelectionRanges(view._selectionRanges);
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
			return this._getAnnotationHandles(pageIndex);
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

	// The selected highlight or underline (as it is being changed, during a drag)
	_getRangeAnnotation() {
		let view = this._view;
		if (view.action?.type === 'updateAnnotationRange') {
			return view.action.annotation;
		}
		if (view._selectedAnnotationIDs.length !== 1 || view._readOnly) {
			return null;
		}
		let annotation = view._annotations.find(x => x.id === view._selectedAnnotationIDs[0]);
		if (!annotation || annotation.readOnly || !['highlight', 'underline'].includes(annotation.type)) {
			return null;
		}
		return annotation;
	}

	_getAnnotationHandles(pageIndex) {
		let annotation = this._getRangeAnnotation();
		if (!annotation) {
			return [];
		}
		let { position } = annotation;
		let ends = [['start', position.pageIndex, position.rects[0]]];
		if (position.nextPageRects) {
			ends.push(['end', position.pageIndex + 1, position.nextPageRects.at(-1)]);
		}
		else {
			ends.push(['end', position.pageIndex, position.rects.at(-1)]);
		}
		let handles = [];
		for (let [which, page, rect] of ends) {
			if (!rect || pageIndex !== undefined && page !== pageIndex) {
				continue;
			}
			let handle = this._getHandle(page, rect, which);
			if (handle) {
				handles.push({ ...handle, pageIndex: page, kind: 'annotation', annotation, color: annotation.color });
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
		let offset = [handle.target[0] - event.clientX, handle.target[1] - event.clientY];
		if (handle.kind === 'annotation') {
			// As the reader's range grippers do: the dragged end is the head
			let selectionRanges = getSelectionRangesByPosition(view._pdfPages, handle.annotation.position, { applyFlow: false });
			if (!selectionRanges.length) {
				return false;
			}
			if (handle.which === 'start') {
				selectionRanges = getReversedSelectionRanges(selectionRanges);
			}
			this._beginDrag(event, handle, {
				type: 'updateAnnotationRange',
				selectionRanges,
				annotation: handle.annotation,
				touch: true,
				offset,
			});
			return true;
		}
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
		view._selectionRanges = selectionRanges;
		this._beginDrag(event, handle, {
			type: 'selectText',
			mode: 'chars',
			triggered: true,
			touch: true,
			// Added to the finger's position on every move: where the drag aims
			offset,
		});
		// The popup would sit over the text being selected; it comes back on release
		view._onSetSelectionPopup();
		return true;
	}

	_beginDrag(event, handle, action) {
		let view = this._view;
		view._clearPendingBackdropTap();
		view.action = action;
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
		try {
			event.target.setPointerCapture(event.pointerId);
		}
		catch (e) {
			// The target can be gone after a re-render; moves still arrive
		}
		view._autoScroll.enable();
		view._render();
		this.updateMagnifier({ clientX: handle.target[0], clientY: handle.target[1] }, event);
	}

	// The part of the selection on screen, all pages of it, in the iframe's client
	// coordinates, for placing the selection popup; null if none of it is visible.
	// (The reader's default places the popup by the selection's first page part,
	// which can be off screen, or cover the text, for a selection across pages)
	getPopupRect() {
		let pages = this._win.PDFViewerApplication.pdfViewer._pages;
		let rect = null;
		for (let range of this._view._selectionRanges) {
			if (range.collapsed) {
				continue;
			}
			let { pageIndex, rects } = range.position;
			let page = pages[pageIndex];
			if (!page?.viewport) {
				continue;
			}
			let base = page.div.getBoundingClientRect();
			for (let pdfRect of rects) {
				let [x1, y1, x2, y2] = page.viewport.convertToViewportRectangle(pdfRect);
				let r = [
					Math.max(0, base.left + Math.min(x1, x2)),
					Math.max(0, base.top + Math.min(y1, y2)),
					Math.min(this._win.innerWidth, base.left + Math.max(x1, x2)),
					Math.min(this._win.innerHeight, base.top + Math.max(y1, y2)),
				];
				if (r[0] >= r[2] || r[1] >= r[3]) {
					continue;
				}
				rect = rect
					? [Math.min(rect[0], r[0]), Math.min(rect[1], r[1]), Math.max(rect[2], r[2]), Math.max(rect[3], r[3])]
					: r;
			}
		}
		return rect;
	}

	// Shows the magnifier for a touch drag aiming at `pointer` (client coordinates, the
	// drag target) with the finger at `finger`; hides it if there's no text there
	updateMagnifier(pointer, finger) {
		let view = this._view;
		let action = view.action;
		if (!action?.touch) {
			this._magnifier.hide();
			return;
		}
		let position = view.pointerEventToPosition(pointer);
		if (!position) {
			// Between pages: keep showing the last line
			return;
		}
		let { pageIndex } = position;
		let chars = view._pdfPages[pageIndex]?.chars;
		let pages = this._win.PDFViewerApplication.pdfViewer._pages;
		let page = pages[pageIndex];
		if (!chars || !page?.viewport) {
			return;
		}
		let index = findGlyphNear(chars, position.rects[0].slice(0, 2), MAGNIFIER_REACH / page.viewport.scale);
		if (index < 0) {
			this._magnifier.hide();
			return;
		}
		let toClient = (pageIndex, pdfRect) => {
			let { div, viewport } = pages[pageIndex];
			let base = div.getBoundingClientRect();
			let [x1, y1, x2, y2] = viewport.convertToViewportRectangle(pdfRect);
			return [
				base.left + Math.min(x1, x2), base.top + Math.min(y1, y2),
				base.left + Math.max(x1, x2), base.top + Math.max(y1, y2),
			];
		};
		let glyph = toClient(pageIndex, chars[index].rect);
		// What the selection covers, drawn over the canvas copy
		let rects = [];
		let addPosition = (position, color) => {
			for (let rect of position.rects || []) {
				rects.push({ rect: toClient(position.pageIndex, rect), color });
			}
			for (let rect of position.nextPageRects || []) {
				rects.push({ rect: toClient(position.pageIndex + 1, rect), color });
			}
		};
		if (action.type === 'updateAnnotationRange') {
			addPosition(action.annotation.position, action.annotation.color);
		}
		else {
			for (let range of view._selectionRanges) {
				if (!range.collapsed) {
					addPosition(range.position, SELECTION_COLOR);
				}
			}
		}
		this._magnifier.show({
			point: { x: pointer.clientX, y: pointer.clientY },
			line: { top: glyph[1], bottom: glyph[3] },
			fingerY: finger.clientY,
			pageDiv: page.div,
			rects,
		});
	}

	// Selection ranges from word to word ({ pageIndex, start, end })
	_getWordSelection(anchor, head) {
		let [from, to] = getWordSpan(anchor, head);
		return getSelectionRanges(this._view._pdfPages, from, to);
	}

	// A long-press selection's finger moved to `position`: the selection's end follows it
	// word by word, sticking to its word (see top). Returns the new selection ranges, or
	// null to keep the selection as it is
	extendWords(position) {
		let view = this._view;
		let action = view.action;
		let { pageIndex } = position;
		let chars = view._pdfPages[pageIndex]?.chars;
		let page = this._win.PDFViewerApplication.pdfViewer._pages[pageIndex];
		if (!action.anchorWord || !chars || !page?.viewport) {
			return null;
		}
		let { scale } = page.viewport;
		let point = position.rects[0].slice(0, 2);
		let head = action.headWord;
		if (head.pageIndex === pageIndex && isNearWord(chars, head, point, WORD_STICKINESS / scale)) {
			return null;
		}
		let index = findGlyphNear(chars, point, EXTEND_REACH / scale);
		if (index < 0) {
			return null;
		}
		head = { pageIndex, ...getWordAround(chars, index) };
		let selectionRanges = this._getWordSelection(action.anchorWord, head);
		if (!selectionRanges.length || selectionRanges[0].collapsed) {
			return null;
		}
		action.headWord = head;
		return selectionRanges;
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
		// On a link a tap follows the link, so a long press selects the annotation over it
		let annotation = view.action.link && (view.getSelectableAnnotations(position) || [])[0];
		if (annotation) {
			view._clearPendingBackdropTap();
			// Triggered, so the release doesn't follow the link
			view.action = { type: 'none', triggered: true };
			view._onSelectAnnotations([annotation.id]);
			view._openAnnotationPopup();
			view._render();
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
		let word = { pageIndex, ...getWordAround(chars, index) };
		let selectionRanges = this._getWordSelection(word, word);
		if (!selectionRanges.length || selectionRanges[0].collapsed) {
			return;
		}
		let [x1, y1, x2, y2] = chars[index].rect;
		let x = (x1 + x2) / 2;
		let y = (y1 + y2) / 2;
		let glyphPosition = { pageIndex, rects: [[x, y, x, y]] };
		view._clearPendingBackdropTap();
		view._selectionRanges = selectionRanges;
		// The view's selectText action extends by words as the finger moves, across
		// pages too, and shows the selection popup on release
		// (extendWords below, for a touch)
		view.action = {
			type: 'selectText',
			mode: 'words',
			triggered: true,
			touch: true,
			anchorWord: word,
			headWord: word,
		};
		view.pointerDownPosition = glyphPosition;
		view._onSetSelectionPopup();
		view._autoScroll.enable();
		view._render();
		let finger = { clientX: press.x, clientY: press.y };
		this.updateMagnifier(finger, finger);
	}
}
