import assert from 'node:assert/strict';
import test from 'node:test';

// range.ts pulls in utilities.js, which reads window at load
globalThis.window ??= { HTMLElement: function () {} };
const { DOMTouchTextSelection } = await import('../../src/dom/common/lib/touch-text-selection');

function setup({ selected = true } = {}) {
	let selection = {
		isCollapsed: !selected,
		cleared: 0,
		removeAllRanges() {
			this.isCollapsed = true;
			this.cleared++;
		},
	};
	let doc = {
		defaultView: { setTimeout: () => 1, clearTimeout() {} },
		getSelection: () => selection,
		// No text anywhere: a long press finds no word
		body: { classList: { add() {}, remove() {} } },
		caretPositionFromPoint: () => null,
	};
	let touch = new DOMTouchTextSelection({
		doc,
		lang: () => 'en',
		canSelect: () => true,
		onExtend() {},
		onExtendEnd() {},
	});
	return { touch, selection };
}

function pointer(type, x, y, { target = { closest: () => null }, pointerType = 'touch' } = {}) {
	return {
		type,
		pointerId: 1,
		pointerType,
		isPrimary: true,
		clientX: x,
		clientY: y,
		composedPath: () => [target],
	};
}

test('DOMTouchTextSelection: a tap clears the selection on pointerup', () => {
	let { touch, selection } = setup();
	touch.handlePointerDown(pointer('pointerdown', 100, 100));
	touch.handlePointerMove(pointer('pointermove', 104, 103));
	touch.handlePointerUp(pointer('pointerup', 104, 103));
	assert.equal(selection.cleared, 1);
});

test('DOMTouchTextSelection: a scroll keeps the selection', () => {
	let { touch, selection } = setup();
	touch.handlePointerDown(pointer('pointerdown', 100, 100));
	touch.handlePointerMove(pointer('pointermove', 100, 140));
	touch.handlePointerUp(pointer('pointerup', 100, 100));
	assert.equal(selection.cleared, 0);

	touch.handlePointerDown(pointer('pointerdown', 100, 100));
	touch.handlePointerUp(pointer('pointercancel', 100, 100));
	assert.equal(selection.cleared, 0);
});

test('DOMTouchTextSelection: a tap on a selection handle keeps the selection', () => {
	let { touch, selection } = setup();
	let handle = { closest: selector => (selector === '.touch-handle' ? {} : null) };
	touch.handlePointerDown(pointer('pointerdown', 100, 100, { target: handle }));
	touch.handlePointerUp(pointer('pointerup', 100, 100));
	assert.equal(selection.cleared, 0);
});

test('DOMTouchTextSelection: a mouse click is left to the browser', () => {
	let { touch, selection } = setup();
	touch.handlePointerDown(pointer('pointerdown', 100, 100, { pointerType: 'mouse' }));
	touch.handlePointerUp(pointer('pointerup', 100, 100, { pointerType: 'mouse' }));
	assert.equal(selection.cleared, 0);
});

test('DOMTouchTextSelection: a long press is no tap, word or not', () => {
	let { touch, selection } = setup();
	touch.handlePointerDown(pointer('pointerdown', 100, 100));
	// The WebView's long press, over no text
	touch.handleContextMenu({ preventDefault() {} });
	assert.ok(touch.consumed(1));
	touch.handlePointerUp(pointer('pointerup', 100, 100));
	assert.equal(selection.cleared, 0);
});
