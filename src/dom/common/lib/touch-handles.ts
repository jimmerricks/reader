// Touch handles for a selected highlight or underline in the DOM views (EPUB,
// snapshot), drawn and dragged like the PDF view's ('reader' touchTextSelection,
// see src/pdf/touch-text-selection.js): a teardrop whose tip is the corner of the
// range's first or last line, a touch radius well above the drawn size, and a drag
// that aims at the middle of the line at the tip, keeping the finger's offset from
// it so the finger doesn't cover the text it moves over.
//
// The geometry is the PDF view's (touch-selection-handles.mjs), which knows text at
// four rotations. DOM text adds right-to-left horizontal lines, which no rotation
// describes (text runs right to left while lines still stack downwards): those are
// computed mirrored, as left-to-right text, and mirrored back.
//
// Coordinates are whatever the rects are in (the overlay's SVG, i.e. page
// coordinates, y down); hit testing and the drag target use the same ones.

import {
	getHandle,
	getHandlePath,
	HANDLE_HIT_RADIUS,
} from '../../../pdf/touch-selection-handles.mjs';

export type Point = [number, number];

export type TouchHandle = {
	which: 'start' | 'end';
	tip: Point;
	center: Point;
	radius: number;
	// Where a drag aims: the middle of the line at the tip
	target: Point;
	// SVG path data of the teardrop
	path: string;
};

export type TextDirection = {
	vertical: boolean;
	rtl: boolean;
};

export { HANDLE_HIT_RADIUS };

type RectLike = { left: number; top: number; right: number; bottom: number };

// Rotation as touch-selection-handles.mjs counts it. Vertical writing in the DOM is
// almost always vertical-rl (CJK): text top to bottom, lines stacking right to left,
// which is its 270
function rotationOf({ vertical }: TextDirection): number {
	return vertical ? 270 : 0;
}

/**
 * The handle at the `which` end of a range whose first (start) or last (end) line
 * box is `rect`.
 */
export function getRangeHandle(rect: RectLike, which: 'start' | 'end', direction: TextDirection): TouchHandle {
	let mirror = direction.rtl && !direction.vertical;
	let box = mirror
		? [-rect.right, rect.top, -rect.left, rect.bottom]
		: [rect.left, rect.top, rect.right, rect.bottom];
	// Inferred from JS: corners come out as any[] | null, but a rect always has them
	let handle = getHandle(box, rotationOf(direction), which) as {
		tip: number[]; center: number[]; target: number[]; square: number[][]; radius: number;
	};
	if (mirror) {
		let flip = ([x, y]: number[]): Point => [-x, y];
		handle = {
			...handle,
			tip: flip(handle.tip),
			center: flip(handle.center),
			target: flip(handle.target),
			square: handle.square.map(flip),
		};
	}
	return {
		which,
		tip: handle.tip as Point,
		center: handle.center as Point,
		radius: handle.radius,
		target: handle.target as Point,
		path: getHandlePath(handle),
	};
}

/**
 * Both handles of a range from its line boxes in reading order, or none if it has no
 * boxes.
 */
export function getRangeHandles(rects: RectLike[], direction: TextDirection): TouchHandle[] {
	if (!rects.length) {
		return [];
	}
	return [
		getRangeHandle(rects[0], 'start', direction),
		getRangeHandle(rects[rects.length - 1], 'end', direction),
	];
}
