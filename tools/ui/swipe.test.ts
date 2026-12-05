// The swipe's geometry (src/ui/actions/swipe.ts, Decision 11 of the phase-5 plan): app.js's pointermove, swipeEnd
// and swipeTo as pure functions (DESIGN 7, IMPLEMENTATION "Swiping a word in the word list"). Each test is named
// after the place in app.js.
// Usage: node --import ./tools/ts-register.mjs --test tools/ui/swipe.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import {
  SWIPE_ANIM,
  SWIPE_BTN,
  SWIPE_QUIET,
  SWIPE_START,
  buttonState,
  swipeEnd,
  swipeOffset,
  swipeStart,
} from "../../src/ui/actions/swipe.ts";

test("the swipe's numbers (app.js)", () => {
  assert.deepEqual([SWIPE_BTN, SWIPE_START, SWIPE_ANIM, SWIPE_QUIET], [96, 10, 200, 700]);
});

test("a swipe starts past 10 px sideways, more sideways than up or down (pointermove)", () => {
  assert.equal(swipeStart(10, 0), "wait");
  assert.equal(swipeStart(5, 8), "wait");
  assert.equal(swipeStart(-10, 3), "wait");
  assert.equal(swipeStart(11, 0), "swipe");
  assert.equal(swipeStart(-11, 0), "swipe");
  assert.equal(swipeStart(12, 10), "swipe");
  assert.equal(swipeStart(11, 11), "scroll");
  assert.equal(swipeStart(3, 11), "scroll");
  assert.equal(swipeStart(3, -11), "scroll");
});

test("the row follows the finger within its width; a new word does not move right (pointermove)", () => {
  assert.equal(swipeOffset(0, -500, 390, true), -390);
  assert.equal(swipeOffset(0, 500, 390, true), 390);
  assert.equal(swipeOffset(0, 40, 390, false), 0);
  assert.equal(swipeOffset(0, -40, 390, false), -40);
  assert.equal(swipeOffset(-96, 20, 390, true), -76);
  assert.equal(swipeOffset(96, -20, 390, true), 76);
});

test("letting go: past half acts, past 96 stays open at 96, else closes; a cancel never acts (swipeEnd)", () => {
  assert.deepEqual(swipeEnd(-196, 390, false), { kind: "act", side: "know" });
  assert.deepEqual(swipeEnd(196, 390, false), { kind: "act", side: "reset" });
  assert.deepEqual(swipeEnd(-195, 390, false), { kind: "open", offset: -96 });
  assert.deepEqual(swipeEnd(-120, 390, false), { kind: "open", offset: -96 });
  assert.deepEqual(swipeEnd(120, 390, false), { kind: "open", offset: 96 });
  assert.deepEqual(swipeEnd(-96, 390, false), { kind: "open", offset: -96 });
  assert.deepEqual(swipeEnd(-95, 390, false), { kind: "close" });
  assert.deepEqual(swipeEnd(0, 390, false), { kind: "close" });
  assert.deepEqual(swipeEnd(-300, 390, true), { kind: "open", offset: -96 });
  assert.deepEqual(swipeEnd(300, 390, true), { kind: "open", offset: 96 });
  assert.deepEqual(swipeEnd(50, 390, true), { kind: "close" });
});

test("a button grows with the offset, fades in over 96 px, fills past half, takes the focus once open (swipeTo)", () => {
  assert.deepEqual(buttonState(48, 390), { width: 48, fade: 0.5, full: false, focusable: false });
  assert.deepEqual(buttonState(96, 390), { width: 96, fade: 1, full: false, focusable: true });
  assert.deepEqual(buttonState(195, 390), { width: 195, fade: 1, full: false, focusable: true });
  assert.deepEqual(buttonState(200, 390), { width: 200, fade: 1, full: true, focusable: true });
  // the button of the other side: hidden
  assert.deepEqual(buttonState(-120, 390), { width: 0, fade: 0, full: false, focusable: false });
  assert.deepEqual(buttonState(0, 390), { width: 0, fade: 0, full: false, focusable: false });
});
