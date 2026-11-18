// A loupe for touch selection drags in 'reader' touch selection mode (PDFView's
// touchTextSelection option): while a finger drags a selection handle or extends a
// long-press selection, a magnified copy of the text at the drag point shows above it,
// so the finger doesn't hide where the selection ends. Android's own Magnifier is
// API 28+ and can't see into the page anyway; this one copies the page canvases.
//
// It draws, in client coordinates of the pdf.js iframe: every canvas of the page under
// the point (pdf.js puts a CSS-scaled base canvas and, when zoomed in, a sharper detail
// canvas in .canvasWrapper), then the selection rects on top (the reader draws those in
// a DOM overlay, which a canvas copy wouldn't include).

// Loupe size, CSS px
const WIDTH = 132;
const HEIGHT = 52;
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

export class TouchMagnifier {
	constructor(win) {
		this._win = win;
		this._root = null;
		this._canvas = null;
	}

	_create() {
		let doc = this._win.document;
		let root = doc.createElement('div');
		root.className = 'touchMagnifier';
		root.style.cssText = 'position: fixed; z-index: 100; pointer-events: none;'
			+ `width: ${WIDTH}px; height: ${HEIGHT}px; border-radius: ${HEIGHT / 2}px;`
			+ 'overflow: hidden; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35);'
			+ 'background: #fff; display: none;';
		let canvas = doc.createElement('canvas');
		canvas.style.cssText = `width: ${WIDTH}px; height: ${HEIGHT}px; display: block;`;
		root.append(canvas);
		doc.body.append(root);
		this._root = root;
		this._canvas = canvas;
	}

	// point: {x, y} client coordinates of what to magnify (the drag target);
	// line: {top, bottom} client coordinates of the line there; fingerY: the finger;
	// pageDiv: the page under the point; rects: [{rect: [x1, y1, x2, y2] client, color}]
	show({ point, line, fingerY, pageDiv, rects }) {
		if (!this._root) {
			this._create();
		}
		let dpr = this._win.devicePixelRatio || 1;
		let lineHeight = line.bottom - line.top;
		let zoom = getMagnifierZoom(lineHeight);
		let placement = getMagnifierPlacement({
			x: point.x,
			lineTop: line.top,
			lineBottom: line.bottom,
			fingerY,
			viewportWidth: this._win.innerWidth,
		});
		let canvas = this._canvas;
		if (canvas.width !== Math.round(WIDTH * dpr)) {
			canvas.width = Math.round(WIDTH * dpr);
			canvas.height = Math.round(HEIGHT * dpr);
		}
		let ctx = canvas.getContext('2d');
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.fillStyle = '#fff';
		ctx.fillRect(0, 0, canvas.width, canvas.height);
		// Client coordinates -> loupe pixels, with the drag point at the centre: a handle
		// drag aims at the middle of its line, a finger drag is on the text. (Glyph boxes
		// can be taller than the line spacing, so their middle can sit on the next line)
		let centerY = point.y;
		let scale = zoom * dpr;
		ctx.setTransform(scale, 0, 0, scale,
			canvas.width / 2 - point.x * scale,
			canvas.height / 2 - centerY * scale);
		ctx.imageSmoothingEnabled = true;
		for (let source of pageDiv.querySelectorAll('.canvasWrapper canvas')) {
			let r = source.getBoundingClientRect();
			if (!source.width || !r.width) {
				continue;
			}
			try {
				ctx.drawImage(source, r.left, r.top, r.width, r.height);
			}
			catch (e) {
				// A canvas being re-rendered can be unreadable for a frame
			}
		}
		for (let { rect, color } of rects) {
			ctx.globalAlpha = 0.4;
			ctx.fillStyle = color;
			ctx.fillRect(rect[0], rect[1], rect[2] - rect[0], rect[3] - rect[1]);
			ctx.globalAlpha = 1;
		}
		let { style } = this._root;
		style.left = placement.left + 'px';
		style.top = placement.top + 'px';
		style.display = 'block';
	}

	hide() {
		if (this._root) {
			this._root.style.display = 'none';
		}
	}

	destroy() {
		this._root?.remove();
		this._root = null;
		this._canvas = null;
	}
}
