// Size, zoom and placement of the touch selection loupe, shared by the PDF view's
// (touch-magnifier.js, which copies the page canvases) and the DOM views'
// (src/dom/common/lib/touch-magnifier.ts, which clones the text).

// Loupe size, CSS px
export const WIDTH = 132;
export const HEIGHT = 52;
// Text in the loupe aims at this line height, CSS px, within the zoom bounds
const TARGET_LINE_HEIGHT = 30;
const MIN_ZOOM = 1.25;
const MAX_ZOOM = 4;
// Space between the loupe and the line it magnifies, and the finger
const GAP = 12;
const FINGER_CLEARANCE = 56;

export function getMagnifierZoom(lineHeight) {
	if (!(lineHeight > 0)) {
		return MIN_ZOOM;
	}
	return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, TARGET_LINE_HEIGHT / lineHeight));
}

// Top-left of the loupe for a drag point: centred on it, above both the magnified line
// and the finger, inside the viewport; below the line if there is no room above
export function getMagnifierPlacement({ x, lineTop, lineBottom, fingerY, viewportWidth }) {
	let left = Math.min(Math.max(x - WIDTH / 2, 4), viewportWidth - WIDTH - 4);
	let top = Math.min(lineTop, fingerY - FINGER_CLEARANCE) - GAP - HEIGHT;
	if (top < 4) {
		top = Math.max(lineBottom, fingerY) + FINGER_CLEARANCE;
	}
	return { left, top, width: WIDTH, height: HEIGHT };
}
