import assert from 'node:assert/strict';
import test from 'node:test';
import { getNoteBlock } from '../../src/dom/common/lib/note-target';

// A minimal element tree: el(tag, display, ...children), strings are text nodes.
// display is what the page's CSS makes of the element
function el(tagName, display, ...children) {
	let element = {
		nodeType: 1,
		tagName,
		display,
		parentElement: null,
		childNodes: children.map(child => (typeof child === 'string'
			? { nodeType: 3, textContent: child }
			: child)),
		get textContent() {
			return this.childNodes.map(node => node.textContent).join('');
		},
	};
	for (let child of element.childNodes) {
		child.parentElement = element;
	}
	return element;
}

const isBlock = element => element.display === 'block';

test('getNoteBlock: the paragraph around a word, not the span made a block inside it', () => {
	let span = el('SPAN', 'block', 'Drop');
	let p = el('P', 'block', span, ' cap and the rest of the paragraph.');
	el('BODY', 'block', el('DIV', 'block', p));
	assert.equal(getNoteBlock(span, isBlock), p);
});

test('getNoteBlock: a list item, not the divs its lines are wrapped in', () => {
	let line = el('DIV', 'block', 'First line');
	let li = el('LI', 'list-item', line, el('DIV', 'block', 'Second line'));
	el('BODY', 'block', el('UL', 'block', li));
	assert.equal(getNoteBlock(line, isBlock), li);
});

test('getNoteBlock: in a page of divs, the div whose text is its own', () => {
	let em = el('EM', 'inline', 'word');
	let para = el('DIV', 'block', 'A paragraph with a ', em, ' in it.');
	let other = el('DIV', 'block', 'Another paragraph.');
	el('BODY', 'block', el('DIV', 'block', para, other));
	assert.equal(getNoteBlock(em, isBlock), para);
});

test('getNoteBlock: a link made a block is part of the text around it', () => {
	let link = el('A', 'block', '[12]');
	let para = el('DIV', 'block', 'As shown before ', link, ', and more.');
	el('BODY', 'block', el('DIV', 'block', para));
	assert.equal(getNoteBlock(link, isBlock), para);
});

test('getNoteBlock: a block in a run of text climbs to the block holding the run', () => {
	let inner = el('DIV', 'block', 'quoted line');
	let outer = el('DIV', 'block', 'Text before ', inner, ' text after.');
	el('BODY', 'block', el('DIV', 'block', outer, el('DIV', 'block', 'Next.')));
	assert.equal(getNoteBlock(inner, isBlock), outer);
});

test('getNoteBlock: a layout table cell is taken only for its own text', () => {
	let p = el('P', 'block', 'Paragraph in a layout cell.');
	let td = el('TD', 'block', p, el('P', 'block', 'Another.'));
	el('BODY', 'block', el('TABLE', 'block', el('TR', 'block', td)));
	assert.equal(getNoteBlock(p, isBlock), p);

	let text = el('TD', 'block', 'Cell text.');
	el('TR', 'block', text);
	assert.equal(getNoteBlock(text, isBlock), text);
});

test('getNoteBlock: text directly in the body goes on the body', () => {
	let span = el('SPAN', 'inline', 'word');
	let body = el('BODY', 'block', 'Loose text ', span);
	el('HTML', 'block', body);
	assert.equal(getNoteBlock(span, isBlock), body);
});

test('getNoteBlock: a block beside loose text in the body stays itself', () => {
	let div = el('DIV', 'block', 'Only text');
	let body = el('BODY', 'block', 'Loose text ', div);
	el('HTML', 'block', body);
	assert.equal(getNoteBlock(div, isBlock), div);
});
