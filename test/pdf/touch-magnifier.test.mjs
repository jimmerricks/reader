import assert from 'node:assert/strict';
import test from 'node:test';

import { getMagnifierPlacement, getMagnifierZoom } from '../../src/pdf/touch-magnifier.js';

test('magnifier zoom brings small text up to a readable size, within bounds', () => {
	assert.equal(getMagnifierZoom(5), 4);
	assert.equal(getMagnifierZoom(15), 2);
	assert.equal(getMagnifierZoom(40), 1.25);
	assert.equal(getMagnifierZoom(0), 1.25);
});

test('magnifier sits above the line and the finger, centred, inside the viewport', () => {
	let p = getMagnifierPlacement({ x: 200, lineTop: 300, lineBottom: 317, fingerY: 340, viewportWidth: 400 });
	assert.equal(p.left, 200 - p.width / 2);
	// Above whichever is higher: the line, or the finger minus its clearance
	assert.equal(p.top + p.height, 340 - 56 - 12);
	// Clamped at the right edge
	let edge = getMagnifierPlacement({ x: 395, lineTop: 300, lineBottom: 317, fingerY: 300, viewportWidth: 400 });
	assert.equal(edge.left, 400 - edge.width - 4);
});

test('magnifier goes below the line when there is no room above', () => {
	let p = getMagnifierPlacement({ x: 100, lineTop: 20, lineBottom: 37, fingerY: 60, viewportWidth: 400 });
	assert.equal(p.top, 60 + 56);
});
