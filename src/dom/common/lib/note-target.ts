// The element a note in an EPUB or snapshot is attached to: the paragraph (or other
// block of text) it's about, as a whole.
//
// A note's position is the range of a whole element, and the nearest block around the
// tapped or selected text (getContainingBlock) is often not the paragraph a reader sees:
// web pages make spans and links display: block or flex (a drop cap, an inline icon, a
// citation link), wrap a paragraph's lines in divs, or put a div inside a paragraph's
// flow. A note made there was attached to a fragment of the paragraph, and its marker
// and range came out odd and hard to predict.
//
// So: the nearest element that is a paragraph by its tag (p, headings, list items,
// captions...); without one (a page of divs), the nearest block that isn't an inline
// element made a block and isn't part of a run of text around it, i.e. whose parent has
// no text of its own beside it. Table cells, quotes and figures aren't in the tag list:
// they can hold a page's whole layout or several paragraphs, so they are taken only by
// the second rule, when their text is the cell's own.

const TEXT_BLOCK_TAGS = new Set([
	'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'DT', 'DD', 'PRE', 'FIGCAPTION', 'CAPTION',
	'ADDRESS',
]);

// Phrasing content: a block only by its CSS, never a paragraph of its own
const INLINE_TAGS = new Set([
	'A', 'ABBR', 'B', 'BDI', 'BDO', 'BIG', 'CITE', 'CODE', 'DEL', 'DFN', 'EM', 'FONT', 'I',
	'INS', 'KBD', 'LABEL', 'MARK', 'Q', 'S', 'SAMP', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP',
	'TIME', 'TT', 'U', 'VAR',
]);

const ROOT_TAGS = new Set(['BODY', 'HTML']);

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;

export function getNoteBlock(element: Element, isBlock: (element: Element) => boolean): Element | null {
	for (let el: Element | null = element; el && !ROOT_TAGS.has(el.tagName); el = el.parentElement) {
		if (TEXT_BLOCK_TAGS.has(el.tagName)) {
			return el;
		}
	}

	let block: Element | null = element;
	while (block && !ROOT_TAGS.has(block.tagName)
			&& (!isBlock(block) || INLINE_TAGS.has(block.tagName))) {
		block = block.parentElement;
	}
	if (!block) {
		return null;
	}
	// Text directly in the body: nothing smaller to attach to
	if (ROOT_TAGS.has(block.tagName)) {
		return block;
	}
	while (block.parentElement && !ROOT_TAGS.has(block.parentElement.tagName)
			&& hasTextBeside(block.parentElement, block, isBlock)) {
		block = block.parentElement;
	}
	return block;
}

// Whether parent has text of its own outside child: a text node, or an inline element
// with text. Then child is a piece of parent's run of text, not a block of its own
function hasTextBeside(parent: Element, child: Element, isBlock: (element: Element) => boolean): boolean {
	for (let node of Array.from(parent.childNodes)) {
		if (node === child) {
			continue;
		}
		if (node.nodeType === TEXT_NODE) {
			if (node.textContent?.trim()) {
				return true;
			}
		}
		else if (node.nodeType === ELEMENT_NODE && node.textContent?.trim()
				&& (!isBlock(node as Element) || INLINE_TAGS.has((node as Element).tagName))) {
			return true;
		}
	}
	return false;
}
