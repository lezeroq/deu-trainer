// The translation stays on (DESIGN 18; src/app/run.ts: build, gapHint, formsHint): the bulb of a sentence with a
// gap (level 5, step 7 of a verb and of a past card) is the switch `settings.tr`, stored at once; while it is on,
// such a sentence opens with its translation, in learn, RANDOM and over a restart. The level-0 card's bulb and the
// sheet's only open and close their translation; "another word" opens it without the switch.
// Usage: node --import ./tools/ts-register.mjs --test tools/app/translation.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import { hintKey } from "../../src/app/catalog.ts";
import type { Exercise } from "../../src/app/exercise.ts";
import type { RunView } from "../../src/app/run.ts";
import { formsSet, pastSet, sample, word } from "../test-helpers.ts";
import type { SetFileJson } from "../test-helpers.ts";
import { harness } from "./harness.ts";
import type { H } from "./harness.ts";

const WOHNUNG = "kurs-herbst:wohnung"; // two sentences, the first translated
const ZIMMER = "kurs-herbst:zimmer"; // one sentence with one gap, translated (the sets below)
const SEIN = "verben-test:sein"; // sentences with one gap, all translated
const AUF = "verben-test:aufstehen"; // separable: sentences with two gaps, translated
const KAM = "vergangenheit-test:kommen-past"; // a past card: its sentences translated

// The harness's sets with a noun that has one translated gap sentence, so its gap always shows that one.
function sets(): { file: SetFileJson; default: boolean }[] {
  const s = sample();
  s.words.push({
    id: "zimmer",
    group: "woche-01",
    w: "Zimmer",
    ru: "комната",
    pos: "noun",
    a: ["das"],
    ex: [["Das [[Zimmer]] ist hell.", "Комната светлая."]],
  });
  return [
    { file: s, default: true },
    { file: formsSet(), default: true },
  ];
}
const settings = (extra = ""): Record<string, string> => ({
  "da1:v2:settings": `{"sets":{"kurs-herbst":true,"verben-test":true}${extra}}`,
});
const open = (storage = settings()): Promise<H> => harness({ builtins: sets(), storage });
// The app started again over what `h` stored (a restart).
const restart = (h: H): Promise<H> => open(Object.fromEntries(h.kv));

const view = (h: H): RunView => h.value(h.app.run.state)!;
type Of<S extends Exercise["screen"]> = Extract<Exercise, { screen: S }>;
const ex = <S extends Exercise["screen"]>(h: H, screen: S): Of<S> => {
  const x = view(h).ex!;
  assert.equal(x.screen, screen);
  return x as Of<S>;
};
// The key of the translation of the exercise's sentence, and whether it is open.
const keyOf = (h: H): string => {
  const x = view(h).ex as Of<"5" | "fs">;
  return hintKey(x.id, x.sentence!.idx);
};
const trOpen = (h: H): boolean => view(h).hints.has(keyOf(h));
// The switch as the app holds it and as it is stored.
const stored = (h: H): unknown => (JSON.parse(h.kv.get("da1:v2:settings")!) as { tr?: unknown }).tr;

test("the gap's bulb is the switch: on, it stays on from exercise to exercise and over a restart; off the same way", async () => {
  const h = await open();
  h.app.debug!.setLevel(ZIMMER, 5);
  h.app.run.start("learn");
  ex(h, "5");
  assert.equal(trOpen(h), false, "the switch is off: the translation is closed");
  assert.equal(h.S.settings.tr, undefined);
  h.app.run.gapHint();
  assert.equal(trOpen(h), true);
  assert.equal(h.S.settings.tr, true);
  assert.equal(stored(h), true, "stored at once");
  h.app.run.dontKnow();
  assert.equal(trOpen(h), true, "the sheet shows the sentence as it was");

  // the next exercise, built by the run: a verb's sentence opens with its translation, the infinitive closed
  h.app.debug!.setLevel(SEIN, 7);
  h.app.run.next();
  const fs = ex(h, "fs");
  assert.equal(fs.id, SEIN);
  assert.equal(trOpen(h), true);
  assert.equal(fs.infOpen, false);
  h.app.run.close();

  // a restart: the switch is read back, a gap opens with its translation, in learn and in RANDOM
  const r = await restart(h);
  assert.equal(r.S.settings.tr, true);
  r.startOne(ZIMMER, "5", "learn");
  assert.equal(trOpen(r), true);
  r.startOne(ZIMMER, "5", "random");
  assert.equal(trOpen(r), true, "RANDOM");
  r.startOne(ZIMMER, "5", "learn");
  r.app.run.gapHint(); // off
  assert.equal(trOpen(r), false);
  assert.equal(r.S.settings.tr, false);
  assert.equal(stored(r), false);
  r.startOne(ZIMMER, "5", "learn");
  assert.equal(trOpen(r), false, "off: the next gap is closed");

  const again = await restart(r);
  assert.equal(again.S.settings.tr, false);
  again.startOne(ZIMMER, "5", "learn");
  assert.equal(trOpen(again), false);
});

test("a gap's bulb works under the sheet; a sentence without a translation has none to switch", async () => {
  const h = await open();
  h.startOne(ZIMMER, "5", "learn");
  h.app.run.dontKnow();
  h.app.run.gapHint();
  assert.deepEqual([trOpen(h), h.S.settings.tr], [true, true]);
  // Wohnung's second sentence has no translation: its gap opens without one, and the bulb does nothing
  h.app.run.close();
  for (let i = 0; i < 10 && !(view(h)?.ex?.screen === "5" && !(view(h).ex as Of<"5">).sentence.ru); i++)
    h.startOne(WOHNUNG, "5", "learn");
  assert.equal(ex(h, "5").sentence.ru, null);
  const before = JSON.stringify([h.S, h.writes, view(h)]);
  h.app.run.gapHint();
  assert.equal(JSON.stringify([h.S, h.writes, view(h)]), before);
});

test("a sentence's translation is known by one key, the word's id and the sentence's index (hintKey)", async () => {
  assert.equal(hintKey(WOHNUNG, 1), `${WOHNUNG}:1`);
  const h = await open(settings(`,"tr":true`));
  // the two sentences take turns: the first one is translated
  h.startOne(WOHNUNG, "5", "learn");
  if (ex(h, "5").sentence.idx !== 0) h.startOne(WOHNUNG, "5", "learn");
  assert.equal(ex(h, "5").sentence.idx, 0);
  assert.deepEqual([...view(h).hints], [hintKey(WOHNUNG, 0)], "the gap opens with it");
});

test("the level-0 card's bulb and the sheet's open and close the translation only, never the switch", async () => {
  for (const tr of [undefined, true, false]) {
    const h = await open(settings(tr === undefined ? "" : `,"tr":${tr}`));
    const written = (): number => h.writes.filter((k) => k === "da1:v2:settings").length;
    // the card
    h.startOne(WOHNUNG, "0", "learn");
    assert.deepEqual([...view(h).hints], [], `tr ${tr}: the card's translation starts closed`);
    h.app.run.hint(`${WOHNUNG}:0`);
    assert.deepEqual([...view(h).hints], [`${WOHNUNG}:0`]);
    h.app.run.hint(`${WOHNUNG}:0`);
    assert.deepEqual([...view(h).hints], []);
    assert.equal(h.S.settings.tr, tr, `tr ${tr}: the card leaves the switch`);
    // the sheet after a gap: its bulb closes and opens the translation, the switch stays
    h.startOne(ZIMMER, "5", "learn");
    assert.equal(trOpen(h), tr === true);
    h.app.run.dontKnow();
    assert.ok(view(h).sheet);
    h.app.run.hint(keyOf(h));
    assert.equal(trOpen(h), tr !== true);
    h.app.run.hint(keyOf(h));
    assert.equal(trOpen(h), tr === true);
    assert.equal(h.S.settings.tr, tr, `tr ${tr}: the sheet leaves the switch`);
    // the sheet of a level-1 exercise
    h.startOne(WOHNUNG, "1", "learn");
    h.app.run.dontKnow();
    h.app.run.hint(`${WOHNUNG}:0`);
    assert.equal(h.S.settings.tr, tr);
    assert.equal(written(), 0, `tr ${tr}: the settings were not written`);
  }
});

test("step 7 with the switch off: the translation (switch on), the infinitive, then the translation closes (switch off)", async () => {
  const h = await open();
  h.S.learn.progress[SEIN] = word(7);
  h.startOne(SEIN, "fs", "learn");
  const x = ex(h, "fs");
  assert.deepEqual([trOpen(h), x.infOpen, h.S.settings.tr], [false, false, undefined]);
  h.app.run.formsHint();
  assert.deepEqual([trOpen(h), x.infOpen, h.S.settings.tr], [true, false, true]);
  assert.equal(stored(h), true);
  h.app.run.formsHint();
  assert.deepEqual([trOpen(h), x.infOpen, h.S.settings.tr], [true, true, true]);
  h.app.run.formsHint(); // the used-up bulb
  assert.deepEqual([trOpen(h), x.infOpen, h.S.settings.tr], [false, true, false]);
  assert.equal(stored(h), false);
});

test("step 7 with the switch on: a new sentence opens translated, the first tap shows the infinitive, the used-up bulb switches off", async () => {
  const h = await open(settings(',"tr":true'));
  h.S.learn.progress[SEIN] = word(7);
  h.startOne(SEIN, "fs", "learn");
  const x = ex(h, "fs");
  assert.deepEqual([trOpen(h), x.infOpen], [true, false]);
  h.app.run.formsHint();
  assert.deepEqual([trOpen(h), x.infOpen, h.S.settings.tr], [true, true, true]);
  h.app.run.dontKnow();
  // the next sentence: back to the translation alone, not closed
  h.app.run.next();
  h.startOne(SEIN, "fs", "learn");
  const y = ex(h, "fs");
  assert.deepEqual([trOpen(h), y.infOpen], [true, false]);
  h.app.run.formsHint();
  h.app.run.formsHint(); // the used-up bulb: the translation closes, the switch goes off
  assert.deepEqual([trOpen(h), y.infOpen, h.S.settings.tr], [false, true, false]);
  h.startOne(SEIN, "fs", "learn");
  assert.deepEqual([trOpen(h), ex(h, "fs").infOpen], [false, false], "off: the next sentence is closed");
});

test("step 7 of a past card opens translated while the switch is on", async () => {
  const h = await harness({
    builtins: [{ file: pastSet(), default: true }],
    storage: { "da1:v2:settings": '{"sets":{"vergangenheit-test":true},"tr":true}' },
  });
  h.S.learn.progress[KAM] = word(7);
  h.startOne(KAM, "fs", "learn");
  const x = ex(h, "fs");
  assert.ok(x.sentence?.ru);
  assert.deepEqual([trOpen(h), x.infOpen], [true, false]);
  h.app.run.formsHint();
  assert.equal(x.infOpen, true);
});

test("'another word fits the gap' opens the translation as before, and leaves the switch as it is", async () => {
  // a verb's gaps: the translation open, the infinitive closed, the switch untouched
  const h = await open();
  h.S.learn.progress[AUF] = word(7, { answers: 3 });
  h.startOne(AUF, "fs", "learn");
  const y = ex(h, "fs");
  h.app.run.formsHint();
  h.app.run.formsHint();
  h.app.run.formsHint(); // the translation closed again, the infinitive shown, the switch off
  assert.deepEqual([trOpen(h), y.infOpen, h.S.settings.tr], [false, true, false]);
  assert.deepEqual(h.app.run.submitGaps(["fährst", "zurück"], 1), { keep: false, focus: 0 });
  assert.equal(y.note, "ex.otherWord");
  assert.deepEqual([trOpen(h), y.infOpen, h.S.settings.tr], [true, false, false]);

  // a word's gap: another noun of the sets
  const g = await open();
  g.startOne(ZIMMER, "5", "learn");
  assert.equal(g.app.run.submitTyped("Wohnung"), "");
  assert.equal(ex(g, "5").note, "ex.otherWord");
  assert.equal(trOpen(g), true);
  assert.equal(g.S.settings.tr, undefined);
});
