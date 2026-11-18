// Geometry for touch text selection in 'reader' mode (see PDFView's
// touchTextSelection option): where the selection handles sit, what a finger hits,
// and which glyph a long press means. Pure functions, in page view coordinates (CSS
// px within the page div, y down) unless noted, so the same numbers drive drawing
// (page.js) and hit testing (pdf-view.js).
//
// The interaction follows MJ PDF's AndroidPdfViewer fork (TextSelectionManager):
// teardrop handles whose tip is the glyph edge, a touch radius well above the
// drawn size, and a drag that keeps the finger's offset from the handle.

// Drawn radius of a handle's circle follows the text's size on screen (its line
// height, CSS px ≈ dp in a WebView), within these bounds: small enough not to cover
// several lines when zoomed out, big enough to see and not oversized when zoomed in
export const HANDLE_RADIUS_MIN = 6;
export const HANDLE_RADIUS_MAX = 14;
const HANDLE_RADIUS_PER_LINE_HEIGHT = 0.6;
// A touch this close to a handle's circle centre grabs it. It doesn't shrink with the
// drawn handle: a fingertip stays the same size
export const HANDLE_HIT_RADIUS = 26;

export function getHandleRadius(lineHeight) {
	return Math.min(HANDLE_RADIUS_MAX, Math.max(HANDLE_RADIUS_MIN, lineHeight * HANDLE_RADIUS_PER_LINE_HEIGHT));
}

// Unit vectors for text at `rotation` degrees in view coordinates: `dir` runs along
// the text, `down` from the top of a line to its bottom. Rotation follows the
// reader's convention (getRectRotationOnText + viewport rotation): 90 is text read
// bottom to top.
export function getTextAxes(rotation) {
	switch (((rotation % 360) + 360) % 360) {
		case 90:
			return { dir: [0, -1], down: [1, 0] };
		case 180:
			return { dir: [-1, 0], down: [0, -1] };
		case 270:
			return { dir: [0, 1], down: [-1, 0] };
		default:
			return { dir: [1, 0], down: [0, 1] };
	}
}

function dot(a, b) {
	return a[0] * b[0] + a[1] * b[1];
}

// The tip of a handle: the bottom corner of the line rect at the selection's start
// or end, in reading direction
export function getHandleTip(rect, rotation, which) {
	let { dir, down } = getTextAxes(rotation);
	let [x1, y1, x2, y2] = rect;
	let corners = [[x1, y1], [x2, y1], [x1, y2], [x2, y2]];
	let sign = which === 'start' ? -1 : 1;
	let best = null;
	let bestScore = -Infinity;
	for (let corner of corners) {
		// Bottom edge first, then the start (or end) along the text
		let score = dot(corner, down) * 1e6 + sign * dot(corner, dir);
		if (score > bestScore) {
			bestScore = score;
			best = corner;
		}
	}
	return best;
}

// Line height of a rect measured across the text
export function getLineHeight(rect, rotation) {
	let { down } = getTextAxes(rotation);
	return down[0] ? rect[2] - rect[0] : rect[3] - rect[1];
}

// A handle for the start or end of a selection whose first (or last) line rect is
// `rect`. The circle hangs below the line, outside the selection: a start handle
// points up and right at its tip, an end handle up and left, as on Android.
export function getHandle(rect, rotation, which, radius) {
	let { dir, down } = getTextAxes(rotation);
	if (radius === undefined) {
		radius = getHandleRadius(getLineHeight(rect, rotation));
	}
	let tip = getHandleTip(rect, rotation, which);
	let side = which === 'start' ? -1 : 1;
	let along = [dir[0] * side * radius, dir[1] * side * radius];
	let below = [down[0] * radius, down[1] * radius];
	let center = [tip[0] + along[0] + below[0], tip[1] + along[1] + below[1]];
	let square = [
		tip,
		[tip[0] + along[0], tip[1] + along[1]],
		center,
		[tip[0] + below[0], tip[1] + below[1]],
	];
	let lineHeight = getLineHeight(rect, rotation);
	// Where a drag aims: the middle of the line at the tip, so that the glyph lookup
	// lands on this line rather than in the gap below it
	let target = [tip[0] - down[0] * lineHeight / 2, tip[1] - down[1] * lineHeight / 2];
	return { which, tip, center, radius, square, target };
}

// SVG path data for a handle: the circle plus the square that turns it into a drop
export function getHandlePath(handle) {
	let round = n => Math.round(n * 100) / 100;
	let [cx, cy] = handle.center;
	let r = handle.radius;
	let circle = `M${round(cx - r)} ${round(cy)}`
		+ `A${round(r)} ${round(r)} 0 1 0 ${round(cx + r)} ${round(cy)}`
		+ `A${round(r)} ${round(r)} 0 1 0 ${round(cx - r)} ${round(cy)}Z`;
	// Both parts must wind the same way, or the nonzero fill leaves a hole where
	// they overlap. The arcs run counterclockwise on screen (negative shoelace area
	// with y down), so the square must too
	let points = handle.square;
	let area = 0;
	for (let i = 0; i < points.length; i++) {
		let [x1, y1] = points[i];
		let [x2, y2] = points[(i + 1) % points.length];
		area += x1 * y2 - x2 * y1;
	}
	if (area > 0) {
		points = points.slice().reverse();
	}
	let square = points.map((p, i) => `${i ? 'L' : 'M'}${round(p[0])} ${round(p[1])}`).join('') + 'Z';
	return circle + square;
}

// The handle nearest to `point` within `hitRadius` of its circle centre, or null.
// Handles and point must be in the same coordinates.
export function hitTestHandles(handles, point, hitRadius = HANDLE_HIT_RADIUS) {
	let best = null;
	let bestDistance = Infinity;
	for (let handle of handles) {
		let distance = Math.hypot(point[0] - handle.center[0], point[1] - handle.center[1]);
		if (distance <= hitRadius && distance < bestDistance) {
			best = handle;
			bestDistance = distance;
		}
	}
	return best;
}

function pointToRectDistance([x, y], [x1, y1, x2, y2]) {
	let dx = Math.max(x1 - x, 0, x - x2);
	let dy = Math.max(y1 - y, 0, y - y2);
	return Math.hypot(dx, dy);
}

// Index of the glyph nearest to `point` if it is within `maxDistance`, else -1.
// PDF coordinates (chars[i].rect, point and distance all in PDF units). Whitespace
// doesn't count: a press between words means the nearer word.
export function findGlyphNear(chars, point, maxDistance) {
	let best = -1;
	let bestDistance = Infinity;
	for (let i = 0; i < chars.length; i++) {
		let char = chars[i];
		if (!char.c || !char.c.trim()) {
			continue;
		}
		let distance = pointToRectDistance(point, char.rect);
		if (distance < bestDistance) {
			bestDistance = distance;
			best = i;
			if (distance === 0) {
				break;
			}
		}
	}
	return bestDistance <= maxDistance ? best : -1;
}
