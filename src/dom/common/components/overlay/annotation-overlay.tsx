import React, {
	memo,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState
} from 'react';
import {
	caretPositionFromPoint,
	collapseToOneCharacter,
	getBoundingPageRect,
	getColumnSeparatedPageRects,
	getPageRects,
	splitRangeToTextNodes,
	supportsCaretPositionFromPoint
} from "../../lib/range";
import { AnnotationType } from "../../../../common/types";
import ReactDOM from "react-dom";
import { IconNoteLarge } from "../../../../common/components/common/icons";
import { closestElement, isRTL, isVertical } from "../../lib/nodes";
import { isSafari } from "../../../../common/lib/utilities";
import { expandRect, rectsEqual } from "../../lib/rect";
import cx from "classnames";
import { SpotlightKey } from "../../dom-view";
import { getRangeHandles, HANDLE_HIT_RADIUS, TouchHandle } from "../../lib/touch-handles";

export type DisplayedAnnotation = {
	id?: string;
	sourceID?: string;
	type: AnnotationType;
	color?: string;
	sortIndex?: string;
	text?: string;
	comment?: string;
	readOnly?: boolean;
	key: string;
	range: Range;
};

export const AnnotationOverlay: React.FC<AnnotationOverlayProps> = (props) => {
	let { iframe, annotations, selectedAnnotationIDs, touchHandles, inlineNotes, contentShift, textSelection, onPointerDown, onPointerUp, onContextMenu, onDragStart, onResizeStart, onResizeEnd, onResizeMove } = props;

	let [isResizing, setResizing] = useState(false);
	let [isPointerDownOutside, setPointerDownOutside] = useState(false);
	let [isAltDown, setAltDown] = useState(false);
	let pointerEventsSuppressed = isResizing || isPointerDownOutside || isAltDown;

	useEffect(() => {
		const win = iframe.contentWindow;
		if (!win) {
			return undefined;
		}

		let handleWindowPointerDown = (event: PointerEvent) => {
			setAltDown(event.altKey);
			if (event.button == 0 && !(event.composedPath()[0] as Element).closest('.annotation-container')) {
				setPointerDownOutside(true);
			}
		};

		let handleWindowPointerEnd = (event: PointerEvent) => {
			setAltDown(event.altKey);
			if (event.button == 0 || event.type === 'pointercancel') {
				setPointerDownOutside(false);
			}
		};

		let handleWindowKeyDownCapture = (event: KeyboardEvent) => {
			if (event.key == 'Alt') {
				setAltDown(true);
			}
		};

		let handleWindowKeyUpCapture = (event: KeyboardEvent) => {
			if (event.key == 'Alt') {
				setAltDown(false);
			}
		};

		win.addEventListener('pointerdown', handleWindowPointerDown, { passive: true });
		win.addEventListener('pointerup', handleWindowPointerEnd, { capture: true, passive: true });
		win.addEventListener('pointercancel', handleWindowPointerEnd, { capture: true, passive: true });
		// Listen for Alt on the iframe window and the root window, because the iframe window doesn't get the event
		// when an annotation text field is focused
		win.addEventListener('keydown', handleWindowKeyDownCapture, { capture: true, passive: true });
		win.addEventListener('keyup', handleWindowKeyUpCapture, { capture: true, passive: true });
		window.addEventListener('keydown', handleWindowKeyDownCapture, { capture: true, passive: true });
		window.addEventListener('keyup', handleWindowKeyUpCapture, { capture: true, passive: true });
		return () => {
			win.removeEventListener('pointerdown', handleWindowPointerDown);
			win.removeEventListener('pointerup', handleWindowPointerEnd, { capture: true });
			win.removeEventListener('pointercancel', handleWindowPointerEnd, { capture: true });
			win.removeEventListener('keydown', handleWindowKeyDownCapture, { capture: true });
			win.removeEventListener('keyup', handleWindowKeyUpCapture, { capture: true });
			window.removeEventListener('keydown', handleWindowKeyDownCapture, { capture: true });
			window.removeEventListener('keyup', handleWindowKeyUpCapture, { capture: true });
		};
	}, [iframe.contentWindow]);

	let handlePointerDown = useCallback((annotation: DisplayedAnnotation, event: React.PointerEvent) => {
		onPointerDown(annotation.id!, event);
	}, [onPointerDown]);

	let handlePointerUp = useCallback((annotation: DisplayedAnnotation, event: React.PointerEvent) => {
		onPointerUp(annotation.id!, event);
	}, [onPointerUp]);

	let handleContextMenu = useCallback((annotation: DisplayedAnnotation, event: React.MouseEvent) => {
		onContextMenu(annotation.id!, event);
	}, [onContextMenu]);

	let handleDragStart = useCallback((annotation: DisplayedAnnotation, dataTransfer: DataTransfer) => {
		onDragStart(annotation.id!, dataTransfer);
	}, [onDragStart]);

	let handleResizeStart = useCallback((annotation: DisplayedAnnotation) => {
		setResizing(true);
		onResizeStart(annotation.id!);
	}, [onResizeStart]);

	let handleResizeEnd = useCallback((annotation: DisplayedAnnotation, range: Range, cancelled: boolean) => {
		setResizing(false);
		onResizeEnd(annotation.id!, range, cancelled);
	}, [onResizeEnd]);

	let widgetContainer = useRef<SVGSVGElement>(null);

	let highlightUnderlines: DisplayedAnnotation[] = [];
	let numSelectedHighlightUnderlines = 0;
	let notes: DisplayedAnnotation[] = [];
	let notePreviews: DisplayedAnnotation[] = [];
	for (let annotation of annotations) {
		if (annotation.type === 'highlight' || annotation.type === 'underline') {
			// Put selected highlights/underlines at the end of the array,
			// so they render on top
			if (annotation.id && selectedAnnotationIDs.includes(annotation.id)) {
				highlightUnderlines.push(annotation);
				numSelectedHighlightUnderlines++;
			}
			else {
				highlightUnderlines.splice(
					highlightUnderlines.length - numSelectedHighlightUnderlines,
					0,
					annotation
				);
			}
		}
		else if (annotation.type == 'note') {
			if (annotation.id) {
				notes.push(annotation);
			}
			else {
				notePreviews.push(annotation);
			}
		}
	}

	return <>
		<svg className={cx('annotation-container blended', { 'disable-pointer-events': pointerEventsSuppressed })}>
			{highlightUnderlines.map((annotation) => {
				if (annotation.id) {
					return (
						<HighlightOrUnderline
							annotation={annotation}
							key={annotation.key}
							selected={selectedAnnotationIDs.includes(annotation.id)}
							singleSelection={selectedAnnotationIDs.length == 1}
							onPointerDown={handlePointerDown}
							onPointerUp={handlePointerUp}
							onContextMenu={handleContextMenu}
							onDragStart={handleDragStart}
							onResizeStart={handleResizeStart}
							onResizeEnd={handleResizeEnd}
							onResizeMove={onResizeMove}
							touchHandles={touchHandles}
							contentShift={contentShift}
							widgetContainer={widgetContainer.current}
						/>
					);
				}
				else {
					return (
						<g className="disable-pointer-events" key={annotation.key}>
							<HighlightOrUnderline
								annotation={annotation}
								selected={false}
								singleSelection={false}
								widgetContainer={widgetContainer.current}
							/>
						</g>
					);
				}
			})}
			{notePreviews.map(annotation => (
				<NotePreview annotation={annotation} key={annotation.key} />
			))}
		</svg>
		<svg
			className={cx('annotation-container', { 'disable-pointer-events': pointerEventsSuppressed })}
			ref={widgetContainer}
		>
			{touchHandles && textSelection && (
				<SelectionHandles
					{...textSelection}
					contentShift={contentShift}
					onResizeMove={onResizeMove}
				/>
			)}
			<StaggeredNotes
				annotations={notes}
				inline={inlineNotes}
				selectedAnnotationIDs={selectedAnnotationIDs}
				onPointerDown={handlePointerDown}
				onPointerUp={handlePointerUp}
				onContextMenu={handleContextMenu}
				onDragStart={handleDragStart}
			/>
		</svg>
	</>;
};
AnnotationOverlay.displayName = 'AnnotationOverlay';

type AnnotationOverlayProps = {
	iframe: HTMLIFrameElement;
	annotations: DisplayedAnnotation[];
	selectedAnnotationIDs: string[];
	onPointerDown: (id: string, event: React.PointerEvent) => void;
	onPointerUp: (id: string, event: React.PointerEvent) => void;
	onContextMenu: (id: string, event: React.MouseEvent) => void;
	onDragStart: (id: string, dataTransfer: DataTransfer) => void;
	onResizeStart: (id: string) => void;
	onResizeEnd: (id: string, range: Range, cancelled: boolean) => void;
	// Touch handles in place of the range grippers (see lib/touch-handles.ts)
	touchHandles?: boolean;
	// Note markers after the last word of their paragraph on screen (DOMView inlineNotes)
	inlineNotes?: boolean;
	// Changes when the content moved under a held range drag without a scroll (an EPUB
	// page turn), so the drag re-reads the text under the finger
	contentShift?: number;
	// The finger's position during a range drag, client coordinates, and where the drag
	// aims and the range it makes (RangeDragMove)
	onResizeMove?: (clientX: number, clientY: number, drag?: RangeDragMove) => void;
	// Touch handles (touchHandles) on the document's text selection, and their drag
	textSelection?: TextSelectionHandlesProps | null;
};

/**
 * The text selection's touch handles: a selected highlight's (Resizer), in the selection's
 * colour. A drag reports each range it makes (onResize); the view sets the selection to it.
 */
export type TextSelectionHandlesProps = {
	range: Range;
	color: string;
	onResizeStart: () => void;
	onResize: (range: Range) => void;
	onResizeEnd: (cancelled: boolean) => void;
};

let SelectionHandles: React.FC<TextSelectionHandlesProps & {
	contentShift?: number;
	onResizeMove?: (clientX: number, clientY: number, drag?: RangeDragMove) => void;
}> = (props) => {
	let { range, color, contentShift, onResizeStart, onResize, onResizeEnd, onResizeMove } = props;
	// The selection when the drag started: Resizer moves one end of it, whatever the
	// selection has become since
	let [dragBase, setDragBase] = useState<Range | null>(null);

	let rects = useMemo(() => {
		let rects: DOMRect[] = [];
		for (let textRange of splitRangeToTextNodes(range)) {
			for (let rect of getPageRects(textRange)) {
				if (rect.width && rect.height) {
					rects.push(rect);
				}
			}
		}
		return rects;
	}, [range]);

	let annotation = useMemo<DisplayedAnnotation>(() => ({
		key: '_textSelection',
		type: 'highlight',
		color,
		range: dragBase ?? range,
	}), [color, dragBase, range]);

	let handleResizeStart = useCallback(() => {
		setDragBase(range);
		onResizeStart();
	}, [onResizeStart, range]);

	let handleResize = useCallback((_annotation: DisplayedAnnotation, newRange: Range) => {
		onResize(newRange);
	}, [onResize]);

	let handleResizeEnd = useCallback((_annotation: DisplayedAnnotation, cancelled: boolean) => {
		setDragBase(null);
		onResizeEnd(cancelled);
	}, [onResizeEnd]);

	if (!supportsCaretPositionFromPoint()) {
		return null;
	}
	return (
		<g fill={color}>
			<Resizer
				annotation={annotation}
				highlightRects={rects}
				touchHandles={true}
				contentShift={contentShift}
				onResizeStart={handleResizeStart}
				onResizeEnd={handleResizeEnd}
				onResize={handleResize}
				onResizeMove={onResizeMove}
			/>
		</g>
	);
};
SelectionHandles.displayName = 'SelectionHandles';

let HighlightOrUnderline: React.FC<HighlightOrUnderlineProps> = (props) => {
	let { annotation, selected, singleSelection, onPointerDown, onPointerUp, onContextMenu, onDragStart, onResizeStart, onResizeEnd, onResizeMove, touchHandles, contentShift, widgetContainer } = props;
	let [isResizing, setResizing] = useState(false);
	let [resizedRange, setResizedRange] = useState(annotation.range);

	let groupRef = useRef<SVGGElement>(null);
	let pathRef = useRef<SVGPathElement>(null);
	let dragImageRef = isSafari ? groupRef : pathRef;

	let handlePointerDown = useCallback((event: React.PointerEvent) => {
		onPointerDown?.(annotation, event);
	}, [annotation, onPointerDown]);

	let handlePointerUp = useCallback((event: React.PointerEvent) => {
		onPointerUp?.(annotation, event);
	}, [annotation, onPointerUp]);

	let handleContextMenu = useCallback((event: React.MouseEvent) => {
		onContextMenu?.(annotation, event);
	}, [annotation, onContextMenu]);

	let handleDragStart = useCallback((event: React.DragEvent) => {
		if (!onDragStart || annotation.text === undefined) {
			return;
		}

		let elem = dragImageRef.current;
		if (elem) {
			let br = elem.getBoundingClientRect();
			event.dataTransfer.setDragImage(elem, event.clientX - br.left, event.clientY - br.top);
		}
		onDragStart(annotation, event.dataTransfer);
	}, [annotation, dragImageRef, onDragStart]);

	let handleResizeStart = useCallback((annotation: DisplayedAnnotation) => {
		setResizing(true);
		setResizedRange(annotation.range);
		onResizeStart?.(annotation);
	}, [onResizeStart]);

	let handleResizeEnd = useCallback((annotation: DisplayedAnnotation, cancelled: boolean) => {
		setResizing(false);
		onResizeEnd?.(annotation, resizedRange, cancelled);
	}, [onResizeEnd, resizedRange]);

	let handleResize = useCallback((annotation: DisplayedAnnotation, range: Range) => {
		setResizedRange(range);
	}, []);

	let allowResize = selected && singleSelection && !annotation.readOnly && supportsCaretPositionFromPoint();

	let isSpotlight = annotation.key === SpotlightKey.ReadAloudActiveSegment
		|| annotation.key === SpotlightKey.ReadAloudActiveSentence;

	useEffect(() => {
		if (!allowResize && isResizing) {
			handleResizeEnd(annotation, true);
		}
	}, [allowResize, annotation, handleResizeEnd, isResizing]);

	let { rects, interactiveRects, commentIconPosition } = useMemo(() => {
		let ranges = splitRangeToTextNodes(isResizing ? resizedRange : annotation.range);
		let rects: DOMRect[] = [];
		let seenRects = new Set<string>();
		let interactiveRects = new Set<DOMRect>();
		for (let range of ranges) {
			let closestInteractiveElement = range.startContainer.parentElement?.closest('a, area');
			for (let rect of getPageRects(range)) {
				if (rect.width == 0 || rect.height == 0) {
					continue;
				}
				if (isSpotlight) {
					let marginInline = 2;
					let marginBlock = 0;

					let element = closestElement(range.startContainer);
					if (element) {
						let lineHeight = parseFloat(getComputedStyle(element).lineHeight);
						if (!isNaN(lineHeight)) {
							marginBlock = (lineHeight - rect.height) / 2;
						}
					}

					rect = expandRect(rect, marginInline, marginBlock);
				}
				let key = JSON.stringify(rect);
				if (seenRects.has(key)) {
					continue;
				}

				rects.push(rect);
				seenRects.add(key);
				if (closestInteractiveElement) {
					interactiveRects.add(rect);
				}
			}
		}

		let commentIconPosition;
		if (annotation.comment) {
			let commentIconRange = ranges[0].cloneRange();
			collapseToOneCharacter(commentIconRange);
			let rect = getBoundingPageRect(commentIconRange);
			commentIconPosition = { x: rect.x, y: rect.y };
		}
		else {
			commentIconPosition = null;
		}

		return { rects, interactiveRects, commentIconPosition };
	}, [annotation.comment, annotation.range, isResizing, isSpotlight, resizedRange]);

	let vert = isVertical(annotation.range.commonAncestorContainer);
	let rtl = isRTL(annotation.range.commonAncestorContainer);
	let underline = annotation.type === 'underline';
	let path = useMemo(() => {
		return (
			<path
				ref={pathRef}
				opacity="50%"
				d={rects.map((rect) => {
					let x = vert && underline ? rect.x + (rtl ? -3 : rect.width) : rect.x;
					let y = !vert && underline ? rect.y + rect.height : rect.y;
					let width = vert && underline ? 3 : rect.width;
					let height = !vert && underline ? 3 : rect.height;
					return `M ${x} ${y} h ${width} v ${height} H ${x} V ${y}`;
				}).join('\n')}
			/>
		);
	}, [rects, rtl, underline, vert]);

	let foreignObjects = useMemo(() => {
		if (isResizing) {
			return [];
		}

		let isCoarsePointer = window.matchMedia('(pointer: coarse)').matches;

		let clickTargetRects = isCoarsePointer
			? rects.map(rect => expandRect(rect, 10))
			: rects;

		if (isCoarsePointer && isSafari) {
			// Don't use a foreignObject, just a normal rect, because Safari
			// makes foreignObjects eat all pointer events within their bounds
			// with no regard for Z ordering. The foreignObject isn't necessary
			// on mobile anyway because we don't support dragging.
			return clickTargetRects.map((rect, i) => (
				<rect
					fill="transparent"
					x={rect.x}
					y={rect.y}
					width={rect.width}
					height={rect.height}
					className="needs-pointer-events annotation-div"
					onPointerDown={handlePointerDown}
					onPointerUp={handlePointerUp}
					onPointerCancel={handlePointerUp}
					onContextMenu={handleContextMenu}
					data-annotation-id={annotation.id}
					key={i + '-rect'}
				/>
			));
		}

		return clickTargetRects.map((rect, i) => (
			// Yes, this is horrible, but SVGs don't support drag events without embedding HTML in a <foreignObject>
			<foreignObject
				x={rect.x}
				y={rect.y}
				width={rect.width}
				height={rect.height}
				className="needs-pointer-events"
				key={i + '-foreign'}
			>
				<div
					className={cx('annotation-div', { 'disable-pointer-events': interactiveRects.has(rect) })}
					style={{
						width: `${rect.width}px`,
						height: `${rect.height}px`
					}}
					draggable={true}
					onPointerDown={handlePointerDown}
					onPointerUp={handlePointerUp}
					onPointerCancel={handlePointerUp}
					onContextMenu={handleContextMenu}
					onDragStart={handleDragStart}
					data-annotation-id={annotation.id}
				/>
			</foreignObject>
		));
	}, [annotation, handleContextMenu, handleDragStart, handlePointerDown, handlePointerUp, interactiveRects, isResizing, rects]);

	let resizer = useMemo(() => {
		return allowResize && (
			<Resizer
				annotation={annotation}
				highlightRects={rects}
				touchHandles={touchHandles}
				contentShift={contentShift}
				onResizeStart={handleResizeStart}
				onResizeEnd={handleResizeEnd}
				onResize={handleResize}
				onResizeMove={onResizeMove}
			/>
		);
	}, [allowResize, annotation, contentShift, handleResize, handleResizeEnd, handleResizeStart, onResizeMove, rects, touchHandles]);

	if (!rects.length) {
		return null;
	}

	// When the user drags the annotation, we *want* to set the drag image to the rendered annotation -- a highlight
	// rectangle for a highlight annotation, an underline for an underline annotation. We don't want to include
	// resizers. But in Safari, passing an SVG sub-element to setDragImage() doesn't actually set the drag image to the
	// rendered content of that element, but rather to all the text contained within its bounding box (but not
	// necessarily within the element itself in the DOM tree). This is very weird and means that underline annotations
	// will have a blank drag image because the underline doesn't overlap any text. So when running in Safari, we pass
	// the whole outer <g> containing the underline/highlight (potentially small) and the interactive <foreignObject>s
	// (big) so that we get all the highlighted text to render in the drag image.
	return <>
		<g
			tabIndex={-1}
			data-annotation-id={annotation.id}
			fill={annotation.color}
			ref={groupRef}
		>
			{path}
			{foreignObjects}
			{!touchHandles && resizer}
		</g>
		{/* Touch handles go in the widget layer: the highlight layer blends (multiply), which
		    would let the text show through them; the PDF view's are opaque */}
		{touchHandles && widgetContainer && resizer && ReactDOM.createPortal(
			<g fill={annotation.color}>{resizer}</g>,
			widgetContainer
		)}
		{widgetContainer && ((selected && !isResizing) || commentIconPosition) && ReactDOM.createPortal(
			<>
				{selected && !isResizing && (
					<SplitSelectionBorder range={annotation.range}/>
				)}
				{commentIconPosition && (
					<CommentIcon {...commentIconPosition} color={annotation.color!}/>
				)}
			</>,
			widgetContainer
		)}
	</>;
};
HighlightOrUnderline.displayName = 'HighlightOrUnderline';
HighlightOrUnderline = memo(HighlightOrUnderline);
type HighlightOrUnderlineProps = {
	annotation: DisplayedAnnotation;
	selected: boolean;
	singleSelection: boolean;
	onPointerDown?: (annotation: DisplayedAnnotation, event: React.PointerEvent) => void;
	onPointerUp?: (annotation: DisplayedAnnotation, event: React.PointerEvent) => void;
	onContextMenu?: (annotation: DisplayedAnnotation, event: React.MouseEvent) => void;
	onDragStart?: (annotation: DisplayedAnnotation, dataTransfer: DataTransfer) => void;
	onResizeStart?: (annotation: DisplayedAnnotation) => void;
	onResizeEnd?: (annotation: DisplayedAnnotation, range: Range, cancelled: boolean) => void;
	onResizeMove?: (clientX: number, clientY: number, drag?: RangeDragMove) => void;
	touchHandles?: boolean;
	contentShift?: number;
	widgetContainer: Element | null;
};

const Note: React.FC<NoteProps> = (props) => {
	let { annotation, staggerIndex, inline, selected, onPointerDown, onPointerUp, onContextMenu, onDragStart } = props;

	let dragImageRef = useRef<SVGSVGElement>(null);
	let doc = annotation.range.commonAncestorContainer.ownerDocument;

	let handleDragStart = useCallback((event: React.DragEvent) => {
		if (!onDragStart || annotation.comment === undefined) {
			return;
		}
		let elem = dragImageRef.current;
		if (elem) {
			let br = elem.getBoundingClientRect();
			event.dataTransfer.setDragImage(elem, event.clientX - br.left, event.clientY - br.top);
		}
		onDragStart(annotation, event.dataTransfer);
	}, [annotation, onDragStart]);

	if (!doc || !doc.defaultView) {
		return null;
	}

	let rtl = isRTL(annotation.range.commonAncestorContainer);
	let staggerOffset = (staggerIndex || 0) * 15;
	let x;
	let y;
	let lineEnd = inline ? getInlineNotePoint(annotation.range, rtl) : null;
	if (lineEnd) {
		x = lineEnd.x + (rtl ? -1 : 1) * staggerOffset;
		y = lineEnd.y;
	}
	else {
		let rect = annotation.range.getBoundingClientRect();
		rect.x += doc.defaultView.scrollX;
		rect.y += doc.defaultView.scrollY;
		x = rect.left + (rtl ? -25 : rect.width + 25) + (rtl ? -1 : 1) * staggerOffset;
		y = rect.top + staggerOffset;
	}
	return (
		<CommentIcon
			ref={dragImageRef}
			annotation={annotation}
			x={x}
			y={y}
			color={annotation.color!}
			opacity={annotation.id ? '100%' : '50%'}
			selected={selected}
			large={true}
			tabIndex={-1}
			onPointerDown={onPointerDown && (event => onPointerDown!(annotation, event))}
			onPointerUp={onPointerUp && (event => onPointerUp!(annotation, event))}
			onContextMenu={onContextMenu && (event => onContextMenu!(annotation, event))}
			onDragStart={handleDragStart}
		/>
	);
};
Note.displayName = 'Note';
type NoteProps = {
	annotation: DisplayedAnnotation,
	staggerIndex?: number,
	inline?: boolean,
	selected: boolean;
	onPointerDown?: (annotation: DisplayedAnnotation, event: React.PointerEvent) => void;
	onPointerUp?: (annotation: DisplayedAnnotation, event: React.PointerEvent) => void;
	onContextMenu?: (annotation: DisplayedAnnotation, event: React.MouseEvent) => void;
	onDragStart?: (annotation: DisplayedAnnotation, dataTransfer: DataTransfer) => void;
};

// Large comment icon (CommentIcon) size, CSS px
const NOTE_ICON_SIZE = 24;

/**
 * Where an inline note's marker goes, page coordinates (the icon's centre): just after the
 * last word of the note's paragraph, on the last of its lines that is on screen, or its
 * last line if none is (it's off screen then anyway). Kept inside the window, so a marker
 * after a full line sits over the line's end rather than off a phone's edge. Null if the
 * range has no text.
 */
function getInlineNotePoint(range: Range, rtl: boolean): { x: number; y: number } | null {
	let win = range.commonAncestorContainer.ownerDocument?.defaultView;
	if (!win) {
		return null;
	}
	let lines: DOMRect[] = [];
	for (let textRange of splitRangeToTextNodes(range)) {
		for (let rect of textRange.getClientRects()) {
			if (rect.width && rect.height) {
				lines.push(rect);
			}
		}
	}
	if (!lines.length) {
		return null;
	}
	let onScreen = lines.filter(rect => rect.bottom > 0 && rect.top < win!.innerHeight
		&& rect.right > 0 && rect.left < win!.innerWidth);
	let last = (onScreen.length ? onScreen : lines).at(-1)!;
	let half = NOTE_ICON_SIZE / 2;
	let x = rtl ? last.left - half - 2 : last.right + half + 2;
	x = Math.min(win.innerWidth - half, Math.max(half, x));
	return { x: x + win.scrollX, y: last.top + last.height / 2 + win.scrollY };
}

let NotePreview: React.FC<NotePreviewProps> = (props) => {
	let { annotation } = props;
	let doc = annotation.range.commonAncestorContainer.ownerDocument;
	if (!doc || !doc.defaultView) {
		return null;
	}

	let rect = annotation.range.getBoundingClientRect();
	rect.x += doc.defaultView.scrollX;
	rect.y += doc.defaultView.scrollY;
	return <SelectionBorder rect={rect} preview={true} key={annotation.key} />;
};
NotePreview.displayName = 'NotePreview';
NotePreview = memo(NotePreview);
type NotePreviewProps = {
	annotation: DisplayedAnnotation;
};

const StaggeredNotes: React.FC<StaggeredNotesProps> = (props) => {
	let { annotations, selectedAnnotationIDs, inline, onPointerDown, onPointerUp, onContextMenu, onDragStart } = props;
	let staggerMap = new Map<string, number>();
	return <>
		{annotations.map((annotation) => {
			let rect = annotation.range.getBoundingClientRect();
			// Stagger notes that share a sort index or visual position
			let posKey = `pos:${Math.round(rect.x / 5)},${Math.round(rect.y / 5)}`;
			let sortKey = `sort:${annotation.sortIndex}`;
			let stagger = Math.max(staggerMap.get(posKey) ?? 0, staggerMap.get(sortKey) ?? 0);
			staggerMap.set(posKey, stagger + 1);
			staggerMap.set(sortKey, stagger + 1);
			if (annotation.id) {
				return (
					<Note
						annotation={annotation}
						staggerIndex={stagger}
						inline={inline}
						key={annotation.key}
						selected={selectedAnnotationIDs.includes(annotation.id)}
						onPointerDown={onPointerDown}
						onPointerUp={onPointerUp}
						onContextMenu={onContextMenu}
						onDragStart={onDragStart}
					/>
				);
			}
			else {
				return (
					<div className="disable-pointer-events" key={annotation.key}>
						<Note
							annotation={annotation}
							staggerIndex={stagger}
							inline={inline}
							key={annotation.key}
							selected={false}
						/>
					</div>
				);
			}
		})}
	</>;
};
StaggeredNotes.displayName = 'StaggeredNotes';
type StaggeredNotesProps = {
	annotations: DisplayedAnnotation[];
	selectedAnnotationIDs: string[];
	inline?: boolean;
	onPointerDown: (annotation: DisplayedAnnotation, event: React.PointerEvent) => void;
	onPointerUp: (annotation: DisplayedAnnotation, event: React.PointerEvent) => void;
	onContextMenu: (annotation: DisplayedAnnotation, event: React.MouseEvent) => void;
	onDragStart: (annotation: DisplayedAnnotation, dataTransfer: DataTransfer) => void;
};

let SelectionBorder: React.FC<SelectionBorderProps> = (props) => {
	let { rect, preview } = props;
	return (
		<rect
			x={rect.left - 5}
			y={rect.top - 5}
			width={rect.width + 10}
			height={rect.height + 10}
			fill="none"
			stroke={preview ? '#aaaaaa' : '#6d95e0'}
			strokeDasharray="10 6"
			strokeWidth={2}/>
	);
};
SelectionBorder.displayName = 'SelectionBorder';
SelectionBorder = memo(SelectionBorder, (prev, next) => {
	return rectsEqual(prev.rect, next.rect) && prev.preview === next.preview;
});
type SelectionBorderProps = {
	rect: DOMRect;
	preview?: boolean;
};

let SplitSelectionBorder: React.FC<SplitSelectionBorderProps> = (props) => {
	let { range } = props;
	return (
		<>
			{getColumnSeparatedPageRects(range)
				.map((sectionRect, i) => <SelectionBorder rect={sectionRect} key={i}/>)}
		</>
	);
};
SplitSelectionBorder.displayName = 'SelectionBorder';
type SplitSelectionBorderProps = {
	range: Range;
};

const Resizer: React.FC<ResizerProps> = (props) => {
	let { annotation, highlightRects, touchHandles, contentShift, onResize, onResizeEnd, onResizeStart, onResizeMove } = props;

	let [resizingSide, setResizingSide] = useState<false | 'start' | 'end'>(false);
	// Touch handles: added to the finger's position on every move, so the drag aims at the
	// middle of the line at the handle's tip, as it did when the finger came down
	let dragOffset = useRef<[number, number]>([0, 0]);
	// The range the drag has made so far: the annotation's until a move changes it
	let dragRange = useRef<Range | null>(null);
	let [pointerCapture, setPointerCapture] = useState<{ elem: Element, pointerId: number } | null>(null);
	let [lastPointerMove, setLastPointerMove] = useState<React.PointerEvent | null>(null);

	let isCoarsePointer = window.matchMedia('(pointer: coarse)').matches;
	let size = isCoarsePointer ? 6 : 3;

	let handlePointerDown = useCallback((event: React.PointerEvent, handle?: TouchHandle) => {
		if (event.button !== 0) {
			return;
		}
		event.preventDefault();
		let view = event.view as unknown as Window;
		dragOffset.current = handle
			// Handles are in page coordinates, the pointer in client coordinates
			? [handle.target[0] - view.scrollX - event.clientX, handle.target[1] - view.scrollY - event.clientY]
			: [0, 0];
		(event.target as Element).setPointerCapture(event.pointerId);
	}, []);

	let handlePointerUp = useCallback((event: React.PointerEvent) => {
		if (event.button !== 0
				|| !resizingSide
				|| !(event.target as Element).hasPointerCapture(event.pointerId)) {
			return;
		}
		(event.target as Element).releasePointerCapture(event.pointerId);
	}, [resizingSide]);

	let handleGotPointerCapture = useCallback((event: React.PointerEvent, side: 'start' | 'end') => {
		setResizingSide(side);
		setPointerCapture({ elem: event.target as Element, pointerId: event.pointerId });
		dragRange.current = annotation.range;
		onResizeStart(annotation);
	}, [annotation, onResizeStart]);

	let handleLostPointerCapture = useCallback(() => {
		setResizingSide(false);
		if (pointerCapture) {
			setPointerCapture(null);
			setLastPointerMove(null);
			onResizeEnd(annotation, false);
		}
	}, [annotation, onResizeEnd, pointerCapture]);

	let handleKeyDown = useCallback((event: KeyboardEvent) => {
		if (event.key !== 'Escape' || !resizingSide || !pointerCapture) {
			return;
		}
		pointerCapture.elem.releasePointerCapture(pointerCapture.pointerId);
		setResizingSide(false);
		setPointerCapture(null);
		onResizeEnd(annotation, true);
	}, [pointerCapture, onResizeEnd, annotation, resizingSide]);

	const doc = annotation.range.commonAncestorContainer.ownerDocument;
	const win = doc?.defaultView;

	useEffect(() => {
		if (!win) {
			return undefined;
		}
		win.addEventListener('keydown', handleKeyDown, true);
		return () => win.removeEventListener('keydown', handleKeyDown, true);
	}, [win, handleKeyDown]);

	// Moves the dragged end to the text at (clientX, clientY)
	let moveTo = useCallback((event: React.PointerEvent, clientX: number, clientY: number) => {
		let isStart = resizingSide === 'start';
		let pos = caretPositionFromPoint(event.view.document, clientX, clientY);
		if (pos) {
			// Just bail if the browser thinks the mouse is over the SVG - that seems to only happen momentarily
			if (pos.offsetNode.nodeType == Node.ELEMENT_NODE && (pos.offsetNode as Element).closest('svg')) {
				return;
			}

			let relativePosition = annotation.range.comparePoint(pos.offsetNode, pos.offset);
			let newRange = annotation.range.cloneRange();
			if (isStart) {
				if (relativePosition <= 0) {
					newRange.setStart(pos.offsetNode, pos.offset);
				}
				else {
					// Resizing the start past the end - swap the two
					newRange.setStart(newRange.endContainer, newRange.endOffset);
					newRange.setEnd(pos.offsetNode, pos.offset);
				}
			}
			else {
				// eslint-disable-next-line no-lonely-if
				if (relativePosition >= 0) {
					newRange.setEnd(pos.offsetNode, pos.offset);
				}
				else {
					// Resizing the end past the start - swap the two
					newRange.setEnd(newRange.startContainer, newRange.startOffset);
					newRange.setStart(pos.offsetNode, pos.offset);
				}
			}

			if (newRange.collapsed
					|| !newRange.toString().trim().length
					|| newRange.getClientRects().length == 0
					// Make sure we stay within one section
					|| doc?.querySelector('[data-section-index]')
						&& !closestElement(newRange.commonAncestorContainer)?.closest('[data-section-index]')) {
				return;
			}
			let boundingRect = newRange.getBoundingClientRect();
			if (!boundingRect.width || !boundingRect.height) {
				return;
			}

			dragRange.current = newRange;
			onResize(annotation, newRange);
		}

		if (win) {
			setLastPointerMove(event);
		}
	}, [annotation, doc, onResize, resizingSide, win]);

	let handlePointerMove = useCallback((event: React.PointerEvent) => {
		let clientX = event.clientX + dragOffset.current[0];
		let clientY = event.clientY + dragOffset.current[1];
		try {
			moveTo(event, clientX, clientY);
		}
		finally {
			onResizeMove?.(event.clientX, event.clientY, {
				aimX: clientX,
				aimY: clientY,
				range: dragRange.current ?? annotation.range,
			});
		}
	}, [annotation, moveTo, onResizeMove]);

	// The content moved under a finger that holds still without scrolling (an EPUB page
	// turned during the drag): read the text under the finger again
	useEffect(() => {
		if (resizingSide && lastPointerMove) {
			handlePointerMove(lastPointerMove);
		}
		// Only when the content moves, not on every move
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [contentShift]);

	useEffect(() => {
		if (!win || !resizingSide || !lastPointerMove) {
			return undefined;
		}
		let scrollAmount = lastPointerMove.clientY < 50 ? -10 : lastPointerMove.clientY >= win.innerHeight - 50 ? 10 : 0;
		if (!scrollAmount) {
			return undefined;
		}

		win.scrollBy({ top: scrollAmount });
		let intervalID = win.setInterval(() => {
			win.scrollBy({ top: scrollAmount });
		}, 20);
		return () => win.clearInterval(intervalID);
	}, [lastPointerMove, resizingSide, win]);

	useEffect(() => {
		if (!win || !resizingSide || !lastPointerMove) {
			return undefined;
		}
		let handleScroll = () => {
			handlePointerMove(lastPointerMove!);
		};
		win.addEventListener('scroll', handleScroll);
		return () => win.removeEventListener('scroll', handleScroll);
	}, [handlePointerMove, lastPointerMove, resizingSide, win]);

	if (!highlightRects.length) {
		return null;
	}

	let vert = isVertical(annotation.range.commonAncestorContainer);
	let rtl = isRTL(annotation.range.commonAncestorContainer);

	if (touchHandles) {
		// Teardrops in the annotation's colour, as the PDF view draws them, each with an
		// invisible circle a fingertip can hit
		return <>
			{getRangeHandles(highlightRects, { vertical: vert, rtl }).map(handle => (
				<g key={handle.which} className="touch-handle">
					<path d={handle.path} fill={annotation.color}/>
					<circle
						cx={handle.center[0]}
						cy={handle.center[1]}
						r={HANDLE_HIT_RADIUS}
						fill="transparent"
						className="resizer inherit-pointer-events"
						onPointerDown={event => handlePointerDown(event, handle)}
						onPointerUp={handlePointerUp}
						onPointerCancel={handlePointerUp}
						onPointerMove={resizingSide == handle.which ? (event => handlePointerMove(event)) : undefined}
						onGotPointerCapture={event => handleGotPointerCapture(event, handle.which)}
						onLostPointerCapture={handleLostPointerCapture}
					/>
				</g>
			))}
		</>;
	}

	let startRect = highlightRects[0];
	let endRect = highlightRects[highlightRects.length - 1];
	return <>
		<rect
			x={vert ? startRect.left : rtl ? startRect.right : startRect.left - size}
			y={vert ? startRect.top - size : startRect.top}
			width={vert ? startRect.width : size}
			height={vert ? size : startRect.height}
			fill={annotation.color}
			className={cx('resizer inherit-pointer-events', { 'resizer-vertical': vert })}
			onPointerDown={handlePointerDown}
			onPointerUp={handlePointerUp}
			onPointerCancel={handlePointerUp}
			onPointerMove={resizingSide == 'start' ? (event => handlePointerMove(event)) : undefined}
			onGotPointerCapture={event => handleGotPointerCapture(event, 'start')}
			onLostPointerCapture={handleLostPointerCapture}
		/>
		<rect
			x={vert ? endRect.left : rtl ? endRect.left - size : endRect.right}
			y={vert ? endRect.bottom : endRect.top}
			width={vert ? endRect.width : size}
			height={vert ? size : endRect.height}
			fill={annotation.color}
			className={cx("resizer inherit-pointer-events", { 'resizer-vertical': vert })}
			onPointerDown={handlePointerDown}
			onPointerUp={handlePointerUp}
			onPointerCancel={handlePointerUp}
			onPointerMove={resizingSide == 'end' ? (event => handlePointerMove(event)) : undefined}
			onGotPointerCapture={event => handleGotPointerCapture(event, 'end')}
			onLostPointerCapture={handleLostPointerCapture}
		/>
	</>;
};
Resizer.displayName = 'Resizer';

/** A range drag's move: where it aims (client coordinates) and the range it has made. */
export type RangeDragMove = {
	aimX: number;
	aimY: number;
	range: Range;
};
type ResizerProps = {
	annotation: DisplayedAnnotation;
	highlightRects: DOMRect[];
	touchHandles?: boolean;
	contentShift?: number;
	onResizeStart: (annotation: DisplayedAnnotation) => void;
	onResizeEnd: (annotation: DisplayedAnnotation, cancelled: boolean) => void;
	onResize: (annotation: DisplayedAnnotation, range: Range) => void;
	onResizeMove?: (clientX: number, clientY: number, drag?: RangeDragMove) => void;
};

let CommentIcon = React.forwardRef<SVGSVGElement, CommentIconProps>((props, ref) => {
	let size = props.large ? 24 : 14;
	let x = props.x - size / 2;
	let y = props.y - size / 2;
	return <>
		<svg
			color={props.color}
			opacity={props.opacity}
			x={x}
			y={y}
			width={size}
			height={size}
			viewBox="0 0 24 24"
			data-annotation-id={props.annotation?.id}
			ref={ref}
		>
			<IconNoteLarge/>
		</svg>
		{props.selected && (
			<SelectionBorder rect={new DOMRect(x, y, size, size)}/>
		)}
		<foreignObject
			x={x}
			y={y}
			width={size}
			height={size}
			className="needs-pointer-events"
			tabIndex={props.tabIndex}
			data-annotation-id={props.annotation?.id}
		>
			<div
				// @ts-ignore
				xmlns="http://www.w3.org/1999/xhtml"
				className="annotation-div"
				style={{ width: `${size}px`, height: `${size}px` }}
				draggable={true}
				onPointerDown={props.onPointerDown}
				onPointerUp={props.onPointerUp}
				onPointerCancel={props.onPointerUp}
				onContextMenu={props.onContextMenu}
				onDragStart={props.onDragStart}
				onDragEnd={props.onDragEnd}
				data-annotation-id={props.annotation?.id}
			/>
		</foreignObject>
	</>;
});
CommentIcon.displayName = 'CommentIcon';
CommentIcon = memo(CommentIcon);
type CommentIconProps = {
	annotation?: { id?: string },
	x: number;
	y: number;
	color: string;
	opacity?: string | number;
	selected?: boolean;
	large?: boolean;
	tabIndex?: number;
	onPointerDown?: (event: React.PointerEvent) => void;
	onPointerUp?: (event: React.PointerEvent) => void;
	onContextMenu?: (event: React.MouseEvent) => void;
	onDragStart?: (event: React.DragEvent) => void;
	onDragEnd?: (event: React.DragEvent) => void;
};
