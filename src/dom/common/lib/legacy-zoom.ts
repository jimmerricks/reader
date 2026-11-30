/**
 * Snapshot and SDT views zoom the page with CSS `zoom: var(--scale)` on the body's
 * children (all but the annotation overlay). Engines that implement zoom as the spec now
 * says (Firefox, Chromium 128+) measure zoomed content in viewport pixels. Older Chromium
 * (Android WebViews of Chrome 119 and earlier) measures it in the zoomed element's own,
 * unzoomed pixels: every box comes back as its viewport position and size divided by the
 * zoom, scrolled or not. The reader places annotations, handles and popups from those
 * boxes, so after a pinch they all sit at 1/scale of where their text is.
 *
 * `installLegacyZoomRects` makes such an engine answer like a standard one inside the
 * view's document: it wraps the document realm's Range and Element box methods and scales
 * their results back up for nodes inside the zoomed content. It does nothing elsewhere.
 * Safari has its own path (DOMView's `_iframeCoordScaleFactor`).
 */

const PROBE_ZOOM = 2;

/** Whether `doc`'s engine measures zoomed content in unzoomed pixels. */
export function usesLegacyZoom(doc: Document): boolean {
	let outer = doc.createElement('div');
	outer.style.cssText = `zoom: ${PROBE_ZOOM}; position: absolute; visibility: hidden; pointer-events: none;`;
	let inner = doc.createElement('div');
	inner.style.cssText = 'width: 10px; height: 10px;';
	outer.append(inner);
	doc.documentElement.append(outer);
	let width = inner.getBoundingClientRect().width;
	outer.remove();
	// Standard: 20. Legacy: 10. Without zoom support at all: also 10, and then nothing
	// is zoomed and the factor below stays 1
	return width > 0 && width < 10 * PROBE_ZOOM * 0.75;
}

/**
 * Scale box results for nodes inside the zoomed content of `win`'s document by the
 * current `--scale`. `overlayID` is the annotation overlay's host, which isn't zoomed.
 */
export function installLegacyZoomRects(win: Window, overlayID: string) {
	let doc = win.document;
	let realm = win as unknown as { Range: typeof Range; Element: typeof Element; DOMRect: typeof DOMRect };

	let currentScale = () => parseFloat(doc.documentElement.style.getPropertyValue('--scale')) || 1;

	let factorFor = (node: Node | null, isRange: boolean) => {
		let scale = currentScale();
		if (scale === 1 || !node) {
			return 1;
		}
		let el = node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement;
		if (!el || el.getRootNode() !== doc) {
			// Inside the overlay's shadow root, or detached
			return 1;
		}
		if (el === doc.body || el === doc.documentElement) {
			// The body and root aren't zoomed, but a range across body children
			// measures their (zoomed) contents
			return isRange ? scale : 1;
		}
		if (!doc.body?.contains(el) || el.closest('#' + overlayID)) {
			return 1;
		}
		return scale;
	};

	let scaleRect = (rect: DOMRect, f: number) => new realm.DOMRect(rect.x * f, rect.y * f, rect.width * f, rect.height * f);

	let wrap = <T extends Range | Element>(
		proto: T,
		nodeOf: (target: T) => Node | null,
		isRange: boolean,
	) => {
		let getBoundingClientRect = proto.getBoundingClientRect;
		let getClientRects = proto.getClientRects;
		proto.getBoundingClientRect = function (this: T) {
			let rect = getBoundingClientRect.call(this);
			let f = factorFor(nodeOf(this), isRange);
			return f === 1 ? rect : scaleRect(rect, f);
		};
		// An array stands in for the DOMRectList: callers index, iterate and read length
		proto.getClientRects = function (this: T) {
			let rects = getClientRects.call(this);
			let f = factorFor(nodeOf(this), isRange);
			return (f === 1 ? rects : Array.from(rects, rect => scaleRect(rect, f))) as unknown as DOMRectList;
		};
	};

	wrap(realm.Range.prototype, range => range.commonAncestorContainer, true);
	wrap(realm.Element.prototype, el => el, false);
}
