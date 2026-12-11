// Classes of the exercise screens made from what they show (src/ui/layout.ts): a long word's class, the gloss's
// "long", the letter boxes' "small", and the letter boxes grouped by words (charBoxes).
// Usage: node --import ./tools/ts-register.mjs --test tools/ui/layout.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import { boxesClass, charGroups, glossClass, lenClass } from "../../src/ui/layout.ts";

test("a long word gets a smaller type: len-l from 13 characters, len-xl from 19 (lenClass)", () => {
  assert.equal(lenClass("Wohnung"), "");
  assert.equal(lenClass("x".repeat(12)), "");
  assert.equal(lenClass("x".repeat(13)), " len-l");
  assert.equal(lenClass("die Sehenswürdigkeit"), " len-xl");
  assert.equal(lenClass("x".repeat(18)), " len-l");
  assert.equal(lenClass("x".repeat(19)), " len-xl");
});

test("a long gloss from 35 characters, a word of it from 15, small letter boxes from 13 (prompt, charBoxes)", () => {
  assert.equal(glossClass("xxxxxx ".repeat(4) + "x".repeat(6)), "");
  assert.equal(glossClass("x".repeat(35)), " long");
  assert.equal(glossClass("x ".repeat(17) + "x"), " long");
  assert.equal(glossClass("x".repeat(14)), "");
  assert.equal(glossClass("достопримечательность"), " long-word");
  assert.equal(glossClass("красивая достопримечательность"), " long-word");
  assert.equal(boxesClass([..."x".repeat(12)]), "");
  assert.equal(boxesClass([..."Sehenswürdigkeit"]), " small");
});

test("the letter boxes are grouped by words, a space starting the next group (charBoxes)", () => {
  assert.deepEqual(charGroups([..."Tag"]), [[0, 1, 2]]);
  assert.deepEqual(charGroups([..."Auf Wiederhören"]), [
    [0, 1, 2],
    [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14],
  ]);
  assert.deepEqual(charGroups([..."a b c"]), [[0], [2], [4]]);
  assert.deepEqual(charGroups([]), [[]]);
});
