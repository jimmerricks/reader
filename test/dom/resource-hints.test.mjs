import assert from 'node:assert/strict';
import test from 'node:test';

import { isResourceHint, removeResourceHints } from '../../src/dom/common/lib/resource-hints';

test('hints that reach a server are recognised, whatever the case or company', () => {
	for (let rel of ['preconnect', 'dns-prefetch', 'prefetch', 'preload', 'modulepreload', 'prerender',
		'PreConnect', 'preconnect dns-prefetch', '  dns-prefetch ']) {
		assert.equal(isResourceHint(rel), true, rel);
	}
});

test('other links are kept', () => {
	for (let rel of ['stylesheet', 'icon', 'canonical', 'alternate stylesheet', 'apple-touch-icon',
		'preconnected', 'x-prefetch', '', null, undefined]) {
		assert.equal(isResourceHint(rel), false, String(rel));
	}
});

test('removeResourceHints removes only the hints', () => {
	let removed = [];
	let link = rel => ({ getAttribute: () => rel, remove: () => removed.push(rel) });
	let links = [link('preconnect'), link('stylesheet'), link('dns-prefetch'), link('icon')];
	removeResourceHints({ querySelectorAll: () => links });
	assert.deepEqual(removed, ['preconnect', 'dns-prefetch']);
});
