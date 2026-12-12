// What the PDF view (src/pdf/touch-text-selection.js) and the DOM views
// (src/dom/common/lib/touch-text-selection.ts) share for touch text selection in 'reader'
// mode: what counts as a finger, and the distances and times that make a long press, a
// tap and a settled scroll, so a selection behaves the same in every file type.

// Movement that cancels a pending long press (scrolling starts beyond this anyway), CSS px
export const LONG_PRESS_SLOP = 8;
// How far from a character a long press may land and still mean it, CSS px
export const LONG_PRESS_REACH = 12;
// How far a finger extending a long-press selection may stray from the word the
// selection ends on and still keep it, CSS px
export const WORD_STICKINESS = 6;
// How far from text that finger may be and still reach a word, CSS px: well beyond the
// long press's reach, since it is moving towards text it means
export const EXTEND_REACH = 40;
// Movement within which a touch is still a tap (a tap clears the selection), CSS px
export const TAP_SLOP = 10;
// Quiet time after which a scroll counts as over (the selection popup comes back), ms
export const SCROLL_SETTLE_DELAY = 250;

/**
 * A finger. Chromium gives an empty pointerType for a contact of unknown tool type, which
 * is what Android 7's `input` command makes (the emulator tests); a stylus is 'pen'.
 *
 * @param {{ pointerType: string }} event
 * @returns {boolean}
 */
export function isTouch(event) {
	return event.pointerType === 'touch' || event.pointerType === '';
}
