// The keyboard map (src/ui/actions/keys.ts, Decision 10 of the phase-5 plan): app.js's keydown listener as data,
// over the run's views of a booted app (tools/app/harness.ts). Each test is named after app.js's branch.
// Usage: node --import ./tools/ts-register.mjs --test tools/ui/keys.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import type { Exercise } from "../../src/app/exercise.ts";
import type { RunView } from "../../src/app/run.ts";
import { applyKey, keyCommand } from "../../src/ui/actions/keys.ts";
import type { KeyPress, KeyTarget } from "../../src/ui/actions/keys.ts";
import { sample, sentenceSet } from "../test-helpers.ts";
import { harness } from "../app/harness.ts";
import type { H } from "../app/harness.ts";

const WOHNUNG = "kurs-herbst:wohnung"; // a noun with sentences
const ARBEIT = "kurs-herbst:arbeit"; // its vowels (level 2) take an "a"
const SEIN = "verben-test:sein"; // a verb with every person irregular
const BOTH = { "da1:v2:settings": '{"sets":{"kurs-herbst":true,"verben-test":true}}' };

const press = (key: string, target: KeyTarget = "other", mods: Partial<KeyPress> = {}): KeyPress => ({
  key,
  meta: false,
  ctrl: false,
  alt: false,
  target,
  ...mods,
});
const view = (h: H): RunView => h.value(h.app.run.state)!;
const peekOpen = (h: H): boolean => h.value(h.app.peek.state) !== null;
const keyOf = (h: H, k: KeyPress): ReturnType<typeof keyCommand> => keyCommand(k, view(h), peekOpen(h));
type Of<S extends Exercise["screen"]> = Extract<Exercise, { screen: S }>;
const exOf = <S extends Exercise["screen"]>(h: H, screen: S): Of<S> => {
  const ex = view(h).ex!;
  assert.equal(ex.screen, screen);
  return ex as Of<S>;
};

// A word put at a level (da1.setLevel), then learn started: its exercise of that level.
async function atLevel(s: number, id = WOHNUNG, p = 0): Promise<H> {
  const h = await harness();
  h.app.debug!.setLevel(id, s, p);
  h.app.run.start("learn");
  assert.equal(view(h).ex!.id, id);
  return h;
}

test("Escape closes the peek, and nothing else works while it is open (keydown)", async () => {
  const h = await atLevel(1);
  assert.equal(keyOf(h, press("Escape")), null); // no card open: Escape does nothing
  h.app.peek.open("Wohnung", { start: false, mark: false, own: null });
  assert.ok(peekOpen(h));
  assert.deepEqual(keyOf(h, press("Escape")), { cmd: { kind: "peekClose" }, prevent: false });
  assert.equal(keyOf(h, press("1")), null); // the choice is under the backdrop
  assert.equal(keyOf(h, press("Enter")), null);
  // the word card's peek has no run
  assert.deepEqual(keyCommand(press("Escape"), null, true), { cmd: { kind: "peekClose" }, prevent: false });
  applyKey({ kind: "peekClose" }, h.app.run, h.app.peek);
  assert.equal(peekOpen(h), false);
  assert.deepEqual(keyOf(h, press("1")), { cmd: { kind: "choose", i: 0 }, prevent: false });
});

test("Enter on a sitting's shown slot goes on, not from a button or field (keydown)", async () => {
  const h = await harness({ storage: BOTH });
  h.startOne(SEIN, "fc", "learn");
  const ex = exOf(h, "fc");
  assert.equal(keyOf(h, press("Enter")), null); // nothing shown yet
  h.app.run.fchoose(ex.options.findIndex((o) => !o.ok));
  assert.equal(ex.sit.shown, true);
  assert.deepEqual(keyOf(h, press("Enter")), { cmd: { kind: "sitNext" }, prevent: true });
  assert.equal(keyOf(h, press("Enter", "button")), null);
  assert.equal(keyOf(h, press("Enter", "input")), null);
  const i = ex.sit.i;
  applyKey({ kind: "sitNext" }, h.app.run, h.app.peek);
  assert.ok(ex.sit.i === i + 1 || view(h).fb !== null, "the next slot, or the end of the sitting");
});

test("level 2: a vowel of the options fills, Backspace clears, Enter checks, not from a field (keydown)", async () => {
  const h = await atLevel(2, ARBEIT);
  const v = exOf(h, "2").vowels;
  assert.ok(v.options.includes("a"), `the options of this draw hold an "a" (${v.options.join("")})`);
  assert.deepEqual(keyOf(h, press("A")), { cmd: { kind: "vowel", ch: "a" }, prevent: true });
  assert.deepEqual(keyOf(h, press(v.options.at(-1)!)), {
    cmd: { kind: "vowel", ch: v.options.at(-1)! },
    prevent: true,
  });
  assert.equal(keyOf(h, press("q")), null); // a letter not among the options
  assert.equal(keyOf(h, press("3")), null);
  assert.deepEqual(keyOf(h, press("Backspace")), { cmd: { kind: "clearVowel" }, prevent: true });
  assert.deepEqual(keyOf(h, press("Backspace", "button")), { cmd: { kind: "clearVowel" }, prevent: true });
  assert.deepEqual(keyOf(h, press("Enter")), { cmd: { kind: "checkVowels" }, prevent: true });
  assert.equal(keyOf(h, press("Enter", "button")), null); // the button's own click
  assert.equal(keyOf(h, press("a", "input")), null);
  assert.equal(keyOf(h, press("Backspace", "input")), null);
});

test("forms choice: 1–9 pick, a digit beyond the options does nothing (keydown)", async () => {
  const h = await harness({ storage: BOTH });
  h.startOne(SEIN, "fc", "learn");
  const ex = exOf(h, "fc");
  const n = ex.options.length;
  assert.ok(n >= 3 && n < 9, `${n} options`);
  assert.deepEqual(keyOf(h, press("1")), { cmd: { kind: "fchoose", i: 0 }, prevent: false });
  assert.deepEqual(keyOf(h, press(String(n))), { cmd: { kind: "fchoose", i: n - 1 }, prevent: false });
  assert.equal(keyOf(h, press(String(n + 1))), null);
  assert.equal(keyOf(h, press("0")), null);
  assert.equal(keyOf(h, press("1", "input")), null);
  assert.deepEqual(keyOf(h, press("1", "button")), { cmd: { kind: "fchoose", i: 0 }, prevent: false });
  h.app.run.fchoose(ex.options.findIndex((o) => !o.ok));
  assert.equal(keyOf(h, press("1")), null); // the options lock while the form is shown
});

test("Enter goes on from the sheet, not from a button (keydown)", async () => {
  const h = await atLevel(1);
  h.app.run.dontKnow();
  assert.ok(view(h).fb);
  assert.deepEqual(keyOf(h, press("Enter")), { cmd: { kind: "next" }, prevent: true });
  assert.deepEqual(keyOf(h, press("Enter", "input")), { cmd: { kind: "next" }, prevent: true });
  assert.equal(keyOf(h, press("Enter", "button")), null);
  assert.equal(keyOf(h, press("1")), null); // the options lock with the sheet
  const seq = view(h).seq;
  applyKey({ kind: "next" }, h.app.run, h.app.peek);
  assert.equal(view(h).seq, seq + 1);
});

test("Enter on the card goes on (keydown)", async () => {
  const h = await atLevel(0);
  exOf(h, "0");
  assert.deepEqual(keyOf(h, press("Enter")), { cmd: { kind: "cardNext" }, prevent: true });
  assert.equal(keyOf(h, press("Enter", "button")), null);
  assert.equal(keyOf(h, press("Enter", "input")), null);
  assert.equal(keyOf(h, press("1")), null);
  const seq = view(h).seq;
  applyKey({ kind: "cardNext" }, h.app.run, h.app.peek);
  assert.equal(view(h).seq, seq + 1);
});

test("level 1: 1 and 2 pick (keydown)", async () => {
  const h = await atLevel(1);
  const ex = exOf(h, "1");
  assert.equal(ex.options.length, 2);
  assert.deepEqual(keyOf(h, press("1")), { cmd: { kind: "choose", i: 0 }, prevent: false });
  assert.deepEqual(keyOf(h, press("2")), { cmd: { kind: "choose", i: 1 }, prevent: false });
  assert.equal(keyOf(h, press("3")), null);
  assert.equal(keyOf(h, press("2", "input")), null);
  assert.equal(keyOf(h, press("Enter")), null);
  applyKey({ kind: "choose", i: 1 }, h.app.run, h.app.peek);
  assert.equal(ex.picked, 1);
  assert.ok(view(h).fb);
});

test("a sentence card's level 1: 1, 2 and 3 pick its translations; its typed levels take no keys (keydown)", async () => {
  const h = await harness({
    storage: { "da1:v2:settings": '{"sets":{"kurs-herbst":true,"saetze-test":true}}' },
    builtins: [
      { file: sample(), default: true },
      { file: sentenceSet(), default: true },
    ],
  });
  const id = "saetze-test:kommst-du-mit";
  h.startOne(id, "sc", "learn");
  const ex = exOf(h, "sc");
  assert.equal(ex.options.length, 3);
  assert.deepEqual(keyOf(h, press("1")), { cmd: { kind: "choose", i: 0 }, prevent: false });
  assert.deepEqual(keyOf(h, press("3")), { cmd: { kind: "choose", i: 2 }, prevent: false });
  assert.equal(keyOf(h, press("4")), null);
  assert.equal(keyOf(h, press("2", "input")), null);
  applyKey({ kind: "choose", i: 2 }, h.app.run, h.app.peek);
  assert.equal(ex.picked, 2);
  assert.ok(view(h).fb);
  assert.equal(keyOf(h, press("1")), null); // the options lock with the sheet
  assert.deepEqual(keyOf(h, press("Enter", "input")), { cmd: { kind: "next" }, prevent: true });
  // the sentence typed: Enter in its field is the field's own (it checks), digits are letters
  h.startOne(id, "sw", "learn");
  assert.equal(keyOf(h, press("Enter", "input")), null);
  assert.equal(keyOf(h, press("1", "input")), null);
  assert.equal(keyOf(h, press("1")), null);
});

test("a sentence card's level 2: Enter checks once every tile is placed, not from a button (keydown)", async () => {
  const h = await harness({
    storage: { "da1:v2:settings": '{"sets":{"kurs-herbst":true,"saetze-test":true}}' },
    builtins: [
      { file: sample(), default: true },
      { file: sentenceSet(), default: true },
    ],
  });
  h.startOne("saetze-test:kommst-du-mit", "so", "learn");
  const ex = exOf(h, "so");
  assert.equal(keyOf(h, press("Enter")), null); // not every tile placed
  for (let i = 0; i < ex.order.tiles.length; i++) h.app.run.orderTile(i);
  assert.deepEqual(keyOf(h, press("Enter")), { cmd: { kind: "checkOrder" }, prevent: true });
  assert.equal(keyOf(h, press("Enter", "button")), null); // the button's own click
  assert.equal(keyOf(h, press("Enter", "input")), null);
  applyKey({ kind: "checkOrder" }, h.app.run, h.app.peek);
  assert.ok(view(h).fb);
});

test("the article exercise: 1, 2, 3 are der, die, das (keydown)", async () => {
  const h = await harness();
  h.startOne(WOHNUNG, "art", "learn");
  exOf(h, "art");
  assert.deepEqual(keyOf(h, press("1")), { cmd: { kind: "artAnswer", a: "der" }, prevent: false });
  assert.deepEqual(keyOf(h, press("2")), { cmd: { kind: "artAnswer", a: "die" }, prevent: false });
  assert.deepEqual(keyOf(h, press("3")), { cmd: { kind: "artAnswer", a: "das" }, prevent: false });
  assert.equal(keyOf(h, press("4")), null);
  assert.equal(keyOf(h, press("1", "input")), null);
  applyKey({ kind: "artAnswer", a: "die" }, h.app.run, h.app.peek);
  assert.equal(view(h).fb!.correct, true); // die Wohnung
});

test("a modifier key, or no run, does nothing (keydown)", async () => {
  const h = await atLevel(1);
  for (const mod of ["meta", "ctrl", "alt"] as const) {
    assert.equal(keyOf(h, press("1", "other", { [mod]: true })), null, mod);
    assert.equal(keyOf(h, press("Enter", "other", { [mod]: true })), null, mod);
  }
  assert.equal(keyCommand(press("Enter"), null, false), null);
  assert.equal(keyCommand(press("1"), null, false), null);
  h.app.run.close(); // back home: the run's view is gone, and with it every key
  assert.equal(h.value(h.app.run.state), null); // so the keys act as with no run (above)
});

test("applyKey calls the run's command", async () => {
  const h = await atLevel(2);
  const v = exOf(h, "2").vowels;
  const ch = v.options[0]!;
  const at = v.sel;
  const seq = view(h).seq;
  applyKey({ kind: "vowel", ch }, h.app.run, h.app.peek);
  assert.equal(v.filled[at!], ch); // as run.vowel: the selected blank, in place
  assert.equal(exOf(h, "2").vowels.filled[at!], ch); // the view's exercise is the one changed
  applyKey({ kind: "clearVowel" }, h.app.run, h.app.peek);
  assert.equal(v.filled[at!], null);
  applyKey({ kind: "vowel", ch }, h.app.run, h.app.peek);
  applyKey({ kind: "checkVowels" }, h.app.run, h.app.peek);
  assert.ok(view(h).fb, "checked");
  assert.equal(view(h).seq, seq);
});
