import assert from 'node:assert/strict';
import test from 'node:test';

import { getRangeHandle, getRangeHandles } from '../../src/dom/common/lib/touch-handles';
import { getHandle } from '../../src/pdf/touch-selection-handles.mjs';

// A line box from x 100 to 300, y 50 to 70 (page coordinates, y down)
const LINE = { left: 100, top: 50, right: 300, bottom: 70 };
const LTR = { vertical: false, rtl: false };
const RTL = { vertical: false, rtl: true };
const VERTICAL = { vertical: true, rtl: false };

test('left-to-right: the same handles as the PDF view', () => {
	for (let which of ['start', 'end']) {
		let dom = getRangeHandle(LINE, which, LTR);
		let pdf = getHandle([100, 50, 300, 70], 0, which);
		assert.deepEqual(dom.tip, pdf.tip);
		assert.deepEqual(dom.center, pdf.center);
		assert.deepEqual(dom.target, pdf.target);
		assert.equal(dom.radius, pdf.radius);
	}
});

test('left-to-right: start hangs below and before the line, end below and after', () => {
	let start = getRangeHandle(LINE, 'start', LTR);
	let end = getRangeHandle(LINE, 'end', LTR);
	assert.deepEqual(start.tip, [100, 70]);
	assert.deepEqual(end.tip, [300, 70]);
	assert.ok(start.center[0] < 100 && start.center[1] > 70);
	assert.ok(end.center[0] > 300 && end.center[1] > 70);
	// Drags aim at the middle of the line at the tip
	assert.deepEqual(start.target, [100, 60]);
	assert.deepEqual(end.target, [300, 60]);
});

test('right-to-left: start at the right end of the line, end at the left, mirrored', () => {
	let start = getRangeHandle(LINE, 'start', RTL);
	let end = getRangeHandle(LINE, 'end', RTL);
	assert.deepEqual(start.tip, [300, 70]);
	assert.deepEqual(end.tip, [100, 70]);
	assert.ok(start.center[0] > 300 && start.center[1] > 70);
	assert.ok(end.center[0] < 100 && end.center[1] > 70);
	assert.deepEqual(start.target, [300, 60]);
	let ltrEnd = getRangeHandle(LINE, 'end', LTR);
	assert.equal(start.center[0] - 300, ltrEnd.center[0] - 300);
});

test('vertical-rl: tips on the left edge of the column (the line bottom), start on top', () => {
	// A column of text from y 100 to 300, x 50 to 70
	let column = { left: 50, top: 100, right: 70, bottom: 300 };
	let start = getRangeHandle(column, 'start', VERTICAL);
	let end = getRangeHandle(column, 'end', VERTICAL);
	assert.deepEqual(start.tip, [50, 100]);
	assert.deepEqual(end.tip, [50, 300]);
	assert.ok(start.center[0] < 50 && start.center[1] < 100);
	assert.ok(end.center[0] < 50 && end.center[1] > 300);
});

test('the path is a closed teardrop', () => {
	let { path } = getRangeHandle(LINE, 'end', RTL);
	assert.match(path, /^M[-\d.]+ [-\d.]+A/);
	assert.equal((path.match(/Z/g) || []).length, 2);
});

test('range handles: first box for start, last box for end; none without boxes', () => {
	let second = { left: 100, top: 80, right: 180, bottom: 100 };
	let [start, end] = getRangeHandles([LINE, second], LTR);
	assert.deepEqual(start.tip, [100, 70]);
	assert.deepEqual(end.tip, [180, 100]);
	assert.deepEqual(getRangeHandles([], LTR), []);
});
