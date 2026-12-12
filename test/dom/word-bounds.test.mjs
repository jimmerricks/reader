import assert from 'node:assert/strict';
import test from 'node:test';
import { getWordBounds } from '../../src/dom/common/lib/word-bounds';

const text = 'Words to read, and turn past.';

test('getWordBounds: the word around a character, from either end or the middle', () => {
	assert.deepEqual(getWordBounds(text, 0, 'en'), [0, 5]);
	assert.deepEqual(getWordBounds(text, 2, 'en'), [0, 5]);
	assert.deepEqual(getWordBounds(text, 4, 'en'), [0, 5]);
	assert.deepEqual(getWordBounds(text, 9, 'en'), [9, 13]);
});

test('getWordBounds: punctuation is a character of its own', () => {
	assert.deepEqual(getWordBounds(text, 13, 'en'), [13, 14]);
	assert.deepEqual(getWordBounds(text, text.length - 1, 'en'), [text.length - 1, text.length]);
});

test('getWordBounds: an apostrophe stays inside its word', () => {
	assert.deepEqual(getWordBounds("don't stop", 1, 'en'), [0, 5]);
});

test('getWordBounds: an unknown language tag falls back to the default', () => {
	assert.deepEqual(getWordBounds(text, 2, 'not a language!'), [0, 5]);
});
