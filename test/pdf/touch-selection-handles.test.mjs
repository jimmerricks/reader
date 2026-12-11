import assert from 'node:assert/strict';
import test from 'node:test';

import {
	findGlyphNear,
	getHandle,
	getHandlePath,
	getHandleRadius,
	getHandleTip,
	getLineHeight,
	getTextAxes,
	getWordAround,
	getWordSpan,
	hitTestHandles,
	isNearWord,
} from '../../src/pdf/touch-selection-handles.mjs';

// A line from x 100 to 300, y 50 to 70 (view coordinates, y down)
const LINE = [100, 50, 300, 70];

test('horizontal text: tips at the bottom corners of the line', () => {
	assert.deepEqual(getHandleTip(LINE, 0, 'start'), [100, 70]);
	assert.deepEqual(getHandleTip(LINE, 0, 'end'), [300, 70]);
	assert.equal(getLineHeight(LINE, 0), 20);
});

test('upside-down text: start at the right, bottom edge on top', () => {
	assert.deepEqual(getHandleTip(LINE, 180, 'start'), [300, 50]);
	assert.deepEqual(getHandleTip(LINE, 180, 'end'), [100, 50]);
});

test('text read bottom to top (90): start at the bottom, glyph bottoms to the right', () => {
	let column = [100, 50, 120, 250];
	assert.deepEqual(getTextAxes(90), { dir: [0, -1], down: [1, 0] });
	assert.deepEqual(getHandleTip(column, 90, 'start'), [120, 250]);
	assert.deepEqual(getHandleTip(column, 90, 'end'), [120, 50]);
	assert.equal(getLineHeight(column, 90), 20);
	assert.deepEqual(getHandleTip(column, 270, 'start'), [100, 50]);
	assert.deepEqual(getHandleTip(column, -90, 'start'), [100, 50]);
});

test('handles hang below the line, outside the selection', () => {
	let start = getHandle(LINE, 0, 'start', 10);
	assert.deepEqual(start.center, [90, 80]);
	assert.deepEqual(start.square, [[100, 70], [90, 70], [90, 80], [100, 80]]);
	let end = getHandle(LINE, 0, 'end', 10);
	assert.deepEqual(end.center, [310, 80]);
	// A drag aims at the middle of the line at the tip
	assert.deepEqual(start.target, [100, 60]);
	assert.deepEqual(end.target, [300, 60]);
});

test('handle size follows the line height on screen, within bounds', () => {
	assert.equal(getHandleRadius(5), 6);
	assert.equal(getHandleRadius(17), 17 * 0.6);
	assert.equal(getHandleRadius(60), 14);
	// Without an explicit radius, a handle takes it from its line
	assert.equal(getHandle(LINE, 0, 'end').radius, 12);
	assert.equal(getHandle([0, 0, 100, 4], 0, 'end').radius, 6);
});

test('handle path: circle plus square, both wound the same way', () => {
	// The end handle's square comes out clockwise and is reversed to match the arcs
	assert.equal(
		getHandlePath(getHandle(LINE, 0, 'end', 10)),
		'M300 80A10 10 0 1 0 320 80A10 10 0 1 0 300 80ZM300 80L310 80L310 70L300 70Z'
	);
	assert.equal(
		getHandlePath(getHandle(LINE, 0, 'start', 10)),
		'M80 80A10 10 0 1 0 100 80A10 10 0 1 0 80 80ZM100 70L90 70L90 80L100 80Z'
	);
});

test('hit test takes the nearest handle within the radius', () => {
	let start = getHandle(LINE, 0, 'start', 10);
	let end = getHandle([100, 50, 120, 70], 0, 'end', 10);
	assert.equal(hitTestHandles([start, end], [90, 80], 26), start);
	// Between both: the nearer one wins
	assert.equal(hitTestHandles([start, end], [125, 80], 26), end);
	assert.equal(hitTestHandles([start, end], [60, 80], 26), null);
});

test('glyph lookup: nearest non-space glyph within the distance', () => {
	let chars = [
		{ c: 'a', rect: [0, 0, 10, 10] },
		{ c: ' ', rect: [10, 0, 14, 10] },
		{ c: 'b', rect: [14, 0, 24, 10] },
	];
	assert.equal(findGlyphNear(chars, [5, 5], 3), 0);
	// On the space: the nearer word
	assert.equal(findGlyphNear(chars, [13, 5], 3), 2);
	assert.equal(findGlyphNear(chars, [11, 5], 3), 0);
	// Below the line, within reach
	assert.equal(findGlyphNear(chars, [20, 12], 3), 2);
	// Too far: nothing, rather than a distant word
	assert.equal(findGlyphNear(chars, [20, 30], 3), -1);
	assert.equal(findGlyphNear([], [0, 0], 3), -1);
});

// Two lines of two words, PDF coordinates (y up). Glyph boxes (font ascent/descent)
// reach well into the other line; the line bands (inlineRect) meet at y 10
function twoLines() {
	let line = (y1, y2, by1, by2, text) => [...text].map((c, i) => ({
		c,
		rect: [i * 10, by1, i * 10 + 10, by2],
		inlineRect: [i * 10, y1, i * 10 + 10, y2],
	}));
	// Top line "ab cd", band 10-20, glyph boxes 4-22; bottom line "ef gh", band 0-10,
	// glyph boxes -2-16
	let chars = [...line(10, 20, 4, 22, 'ab cd'), ...line(0, 10, -2, 16, 'ef gh')];
	chars = chars.filter(char => char.c !== ' ');
	chars[1].wordBreakAfter = true;
	chars[3].wordBreakAfter = true;
	chars[3].lineBreakAfter = true;
	chars[5].wordBreakAfter = true;
	chars[7].lineBreakAfter = true;
	return chars;
}

test('findGlyphNear: a point in a line\'s band is on that line, not where glyph boxes overlap', () => {
	let chars = twoLines();
	// Bottom of the top line, inside the bottom line's glyph boxes: still the top line
	assert.equal(findGlyphNear(chars, [5, 11], 3), 0);
	// Top of the bottom line, inside the top line's glyph boxes: the bottom line
	assert.equal(findGlyphNear(chars, [5, 9], 3), 4);
});

test('getWordAround: the word of a glyph, never past a line end', () => {
	let chars = twoLines();
	assert.deepEqual(getWordAround(chars, 0), { start: 0, end: 2 });
	assert.deepEqual(getWordAround(chars, 3), { start: 2, end: 4 });
	assert.deepEqual(getWordAround(chars, 7), { start: 6, end: 8 });
	// A line end without a word break still ends the word
	chars[3].wordBreakAfter = false;
	assert.deepEqual(getWordAround(chars, 3), { start: 2, end: 4 });
	assert.deepEqual(getWordAround(chars, 4), { start: 4, end: 6 });
});

test('isNearWord: within the slop of the word keeps it', () => {
	let chars = twoLines();
	let word = { start: 0, end: 2 };
	assert.equal(isNearWord(chars, word, [15, 15], 0), true);
	assert.equal(isNearWord(chars, word, [15, 8], 3), true);
	assert.equal(isNearWord(chars, word, [15, 5], 3), false);
	assert.equal(isNearWord(chars, word, [24, 15], 3), false);
});

test('getWordSpan: whole words at both ends, either direction', () => {
	let a = { pageIndex: 0, start: 4, end: 6 };
	let b = { pageIndex: 0, start: 10, end: 15 };
	assert.deepEqual(getWordSpan(a, b), [{ pageIndex: 0, offset: 4 }, { pageIndex: 0, offset: 15 }]);
	assert.deepEqual(getWordSpan(b, a), [{ pageIndex: 0, offset: 15 }, { pageIndex: 0, offset: 4 }]);
	assert.deepEqual(getWordSpan(a, a), [{ pageIndex: 0, offset: 4 }, { pageIndex: 0, offset: 6 }]);
	let c = { pageIndex: 1, start: 0, end: 3 };
	assert.deepEqual(getWordSpan(b, c), [{ pageIndex: 0, offset: 10 }, { pageIndex: 1, offset: 3 }]);
});
