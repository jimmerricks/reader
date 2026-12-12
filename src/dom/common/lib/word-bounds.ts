// Word boundaries for touch text selection (touch-text-selection.ts), apart from it so
// tests can load it without a browser.

/** [start, end) of the word around text[index], or just that character if it isn't in one. */
export function getWordBounds(text: string, index: number, lang: string): [number, number] {
	// Chrome 87+; the type is in lib es2022.intl, which the project's TS target leaves out
	let Segmenter = (Intl as unknown as { Segmenter?: new (lang: string | undefined,
		options: { granularity: 'word' }) => { segment(text: string): Iterable<{
			segment: string; index: number; isWordLike?: boolean;
		}> } }).Segmenter;
	if (Segmenter) {
		let segmenter;
		try {
			segmenter = new Segmenter(lang || undefined, { granularity: 'word' });
		}
		catch {
			segmenter = new Segmenter(undefined, { granularity: 'word' });
		}
		for (let segment of segmenter.segment(text)) {
			let end = segment.index + segment.segment.length;
			if (index >= segment.index && index < end) {
				return segment.isWordLike ? [segment.index, end] : [index, index + 1];
			}
		}
		return [index, index + 1];
	}
	let isWordChar = (c: string) => /[\p{L}\p{N}\p{M}_'’-]/u.test(c);
	if (!isWordChar(text[index])) {
		return [index, index + 1];
	}
	let start = index;
	let end = index + 1;
	while (start > 0 && isWordChar(text[start - 1])) {
		start--;
	}
	while (end < text.length && isWordChar(text[end])) {
		end++;
	}
	return [start, end];
}
