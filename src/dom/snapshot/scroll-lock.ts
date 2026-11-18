// Snapshots saved while the page had a dialog open (a cookie-consent wall, a sign-in or
// subscription prompt) can keep the page's scroll lock after the capture tool dropped the
// dialog itself. Example: a Guardian snapshot saved by SingleFile with Sourcepoint's
// consent message open keeps `<html class="sp-message-open">` and the rule
// `.sp-message-open body { overflow: hidden !important; position: fixed !important }`,
// so the article can't be scrolled past its first screen. Scripts don't run in snapshots,
// so nothing will ever remove the class.
//
// Rather than chase class names, look at the effect: if neither the viewport nor the
// body can scroll although the body's content is much taller than the view, release the
// lock on <html> and <body>. Pages that scroll are left alone.

const LOCKED_OVERFLOW = new Set(['hidden', 'clip']);
const SCROLLING_OVERFLOW = new Set(['auto', 'scroll', 'overlay']);
// Content up to this much taller than the view isn't worth unlocking (and may be
// meant to fit)
const MIN_CONTENT_RATIO = 1.25;

export interface ScrollLockMetrics {
	viewportHeight: number;
	// document.scrollingElement
	rootScrollHeight: number;
	rootClientHeight: number;
	rootOverflowY: string;
	body: {
		overflowY: string;
		position: string;
		scrollHeight: number;
		clientHeight: number;
	};
}

export function isScrollLocked(m: ScrollLockMetrics): boolean {
	let rootScrolls = m.rootScrollHeight > m.rootClientHeight + 1 && !LOCKED_OVERFLOW.has(m.rootOverflowY);
	let bodyScrolls = SCROLLING_OVERFLOW.has(m.body.overflowY)
		&& m.body.position !== 'fixed'
		&& m.body.scrollHeight > m.body.clientHeight + 1;
	if (rootScrolls || bodyScrolls) {
		return false;
	}
	return m.body.scrollHeight > m.viewportHeight * MIN_CONTENT_RATIO;
}

function measure(doc: Document): ScrollLockMetrics | null {
	let win = doc.defaultView;
	let root = doc.scrollingElement as HTMLElement | null;
	let { body } = doc;
	if (!win || !root || !body) {
		return null;
	}
	let bodyStyle = win.getComputedStyle(body);
	return {
		viewportHeight: win.innerHeight,
		rootScrollHeight: root.scrollHeight,
		rootClientHeight: root.clientHeight,
		rootOverflowY: win.getComputedStyle(doc.documentElement).overflowY,
		body: {
			overflowY: bodyStyle.overflowY,
			position: bodyStyle.position,
			scrollHeight: body.scrollHeight,
			clientHeight: body.clientHeight,
		},
	};
}

// Releases a leftover scroll lock; returns whether it did. Inline !important
// declarations win over the page's own !important rules
export function releaseScrollLock(doc: Document): boolean {
	let metrics = measure(doc);
	if (!metrics || !isScrollLocked(metrics)) {
		return false;
	}
	let set = (element: HTMLElement, properties: Record<string, string>) => {
		for (let [name, value] of Object.entries(properties)) {
			element.style.setProperty(name, value, 'important');
		}
	};
	set(doc.documentElement, {
		'overflow-y': 'auto',
		'height': 'auto',
		'max-height': 'none',
		'position': 'static',
	});
	set(doc.body, {
		'overflow': 'visible',
		'height': 'auto',
		'max-height': 'none',
		'position': 'static',
	});
	return true;
}
