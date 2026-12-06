// The swipe of a row of the word list as geometry (Decision 11 of the phase-5 plan; DESIGN 7, IMPLEMENTATION
// "Swiping a word in the word list"; app.js's pointermove, swipeEnd and swipeTo): swipe left shows "Уже знаю" at the
// right edge, swipe right (a word with progress only) "Учить заново" at the left. Past SWIPE_BTN the row stays open
// (stage one); past half its width the button fills it and letting go acts (stage two). swipeRows.ts follows the
// pointer and draws it.

export const SWIPE_BTN = 96; // width of the button of an open row
export const SWIPE_START = 10; // sideways move before a swipe starts
export const SWIPE_ANIM = 200; // the snap of a row (the transition of .wrows li.snap)
export const SWIPE_QUIET = 700; // a click on a row until then ends a swipe, not a tap (it does not open the word)

// What a move of the pointer by (dx, dy) from where it went down is: a scroll of the list (more up or down than
// sideways, past SWIPE_START), a swipe (more sideways, past SWIPE_START), or not yet either.
export function swipeStart(dx: number, dy: number): "wait" | "scroll" | "swipe" {
  if (Math.abs(dy) > SWIPE_START && Math.abs(dy) >= Math.abs(dx)) return "scroll";
  if (Math.abs(dx) <= SWIPE_START || Math.abs(dx) <= Math.abs(dy)) return "wait";
  return "swipe";
}

// The row's offset: where it was (`base`, an open row's) plus the move, within the row's width; a word without
// progress (`reset` false) does not move to the right.
export function swipeOffset(base: number, dx: number, width: number, reset: boolean): number {
  const off = Math.max(-width, Math.min(width, base + dx));
  return reset ? off : Math.min(0, off);
}

export type SwipeEnd = { kind: "act"; side: "know" | "reset" } | { kind: "open"; offset: number } | { kind: "close" };

// Letting go at `offset`: past half the row acts (never on a cancel), past SWIPE_BTN the row stays open with its
// button in view, else it closes.
export function swipeEnd(offset: number, width: number, cancel: boolean): SwipeEnd {
  const a = Math.abs(offset);
  if (!cancel && a > width / 2) return { kind: "act", side: offset < 0 ? "know" : "reset" };
  if (a >= SWIPE_BTN) return { kind: "open", offset: Math.sign(offset) * SWIPE_BTN };
  return { kind: "close" };
}

// A button uncovered by `shown` px of its side (negative: the other side's move): as wide, its label fading in over
// SWIPE_BTN, filling the row past half its width, reachable by Tab once the row is open.
export function buttonState(
  shown: number,
  width: number,
): { width: number; fade: number; full: boolean; focusable: boolean } {
  const w = Math.max(0, shown);
  return { width: w, fade: Math.min(1, w / SWIPE_BTN), full: w > width / 2, focusable: w >= SWIPE_BTN };
}
