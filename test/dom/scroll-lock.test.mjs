import assert from 'node:assert/strict';
import test from 'node:test';

import { isScrollLocked } from '../../src/dom/snapshot/scroll-lock';

function metrics(overrides = {}) {
	return {
		viewportHeight: 800,
		rootScrollHeight: 800,
		rootClientHeight: 800,
		rootOverflowY: 'scroll',
		...overrides,
		body: {
			overflowY: 'visible',
			position: 'static',
			scrollHeight: 15000,
			clientHeight: 15000,
			...overrides.body,
		},
	};
}

test('a consent-dialog lock (body fixed, overflow hidden) on a long page is a lock', () => {
	// The Guardian snapshot: html pinned to 100vh, body fixed with overflow hidden
	assert.equal(isScrollLocked(metrics({ body: { overflowY: 'hidden', position: 'fixed', clientHeight: 800 } })), true);
	// Overflow hidden on the root alone
	assert.equal(isScrollLocked(metrics({ rootOverflowY: 'hidden', rootScrollHeight: 15000 })), true);
});

test('a page that scrolls is left alone', () => {
	assert.equal(isScrollLocked(metrics({ rootScrollHeight: 15000 })), false);
	// The body as the scroller (html overflow hidden, body overflow auto)
	assert.equal(isScrollLocked(metrics({
		rootOverflowY: 'hidden',
		body: { overflowY: 'auto', clientHeight: 800 },
	})), false);
});

test('a page about the height of the view is left alone', () => {
	assert.equal(isScrollLocked(metrics({ body: { overflowY: 'hidden', scrollHeight: 900, clientHeight: 800 } })), false);
});
