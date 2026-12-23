// The answers of every exercise (src/app/run.ts): the choice, the vowels, the letters, the typed word and the
// gap, the article exercise, the forms choice and typing, a verb's gaps and its bulb, with the notes and the one
// free retry. The brackets after a test's name tag what it covers; the expected values come from DESIGN.
// Usage: node --import ./tools/ts-register.mjs --test tools/app/answers.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import type { Exercise } from "../../src/app/exercise.ts";
import type { RunView } from "../../src/app/run.ts";
import * as D from "../../src/domain/drills.ts";
import * as X from "../../src/domain/exercises.ts";
import * as F from "../../src/domain/forms.ts";
import { formsSet, sample, TODAY, word } from "../test-helpers.ts";
import type { SetFileJson } from "../test-helpers.ts";
import { harness } from "./harness.ts";
import type { H } from "./harness.ts";

const WOHNUNG = "kurs-herbst:wohnung"; // die Wohnung: two sentences, the first translated; forms Wohnung, Wohnungen
const SEE = "kurs-herbst:see"; // der/die See: a noun with two articles
const LONG = "kurs-herbst:sehenswuerdigkeit"; // a long noun: four blanks
const APARTMENT = "Appartement"; // the same gloss as Wohnung: a synonym
const SEIN = "verben-test:sein"; // every person irregular; sentences with one gap, translated
const AUF = "verben-test:aufstehen"; // separable: sentences with two gaps, translated
const HABEN = "verben-test:haben"; // its sentences without translations (the test set below)

// The harness's sets with what the tests need: a noun with two articles, a long noun, a synonym of Wohnung, and a
// verb whose sentences have no translation.
function sets(): { file: SetFileJson; default: boolean }[] {
  const s = sample();
  s.words.push(
    { id: "see", group: "woche-01", w: "See", ru: "озеро", pos: "noun", a: ["der", "die"], pl: "Seen" },
    {
      id: "sehenswuerdigkeit",
      group: "woche-01",
      w: "Sehenswürdigkeit",
      ru: "достопримечательность",
      pos: "noun",
      a: ["die"],
    },
    { id: "appartement", group: "woche-01", w: APARTMENT, ru: "квартира", pos: "noun", a: ["das"] },
  );
  const v = formsSet();
  const haben = v.words.find((w) => w.id === "haben")!;
  haben.ex = haben.ex.map(([text]) => [text]);
  return [
    { file: s, default: true },
    { file: v, default: true },
  ];
}
const SETTINGS = { "da1:v2:settings": '{"sets":{"kurs-herbst":true,"verben-test":true}}' };
const open = (): Promise<H> => harness({ builtins: sets(), storage: SETTINGS });

const view = (h: H): RunView => h.value(h.app.run.state)!;
type Screen<S extends Exercise["screen"]> = Exercise & { screen: S };
const ex = <S extends Exercise["screen"]>(h: H, screen: S): Screen<S> => {
  const x = view(h).ex!;
  assert.equal(x.screen, screen);
  return x as Screen<S>;
};
// What must stay as it was after a command that does nothing: the stored state, the writes and the exercise.
const snapshot = (h: H): string => JSON.stringify([h.S, h.writes, view(h).ex, view(h).fb, view(h).seq]);

test("typed: the article first, then not empty; both keep the field (submitTyped)", async () => {
  const h = await open();
  h.startOne(WOHNUNG, "5a", "learn");
  const x = ex(h, "5a");
  assert.equal(x.askArticle, true);
  const before = JSON.stringify(h.S);
  assert.equal(h.app.run.submitTyped("Wohnung"), "Wohnung");
  assert.equal(ex(h, "5a").note, "ex.pickArticle");
  assert.equal(view(h).fb, null);
  h.app.run.article("die");
  assert.equal(ex(h, "5a").article, "die");
  assert.equal(ex(h, "5a").note, null); // the note asked for the article
  assert.equal(h.app.run.submitTyped("  "), "  ");
  assert.equal(ex(h, "5a").note, "ex.empty");
  h.app.run.article("der"); // another note stays
  assert.equal(ex(h, "5a").note, "ex.empty");
  assert.equal(ex(h, "5a").retried, false);
  assert.equal(JSON.stringify(h.S), before); // nothing counted
});

test("typed: a form or a synonym gets one retry with the field cleared, the second answer is judged (submitTyped)", async () => {
  const h = await open();
  h.startOne(WOHNUNG, "5a", "learn");
  h.app.run.article("die");
  assert.equal(h.app.run.submitTyped("Wohnungen"), ""); // the plural: a form
  assert.equal(ex(h, "5a").note, "ex.form");
  assert.equal(ex(h, "5a").retried, true);
  assert.equal(view(h).fb, null);
  assert.equal(h.app.run.submitTyped(APARTMENT), null); // no second retry: judged
  assert.equal(view(h).fb!.correct, false);
  assert.equal(view(h).fb!.given, `die ${APARTMENT}`);
  assert.equal(ex(h, "5a").typed, APARTMENT);
  assert.equal(h.S.learn.progress[WOHNUNG]!.wrongAnswers, 1);

  const s = await open();
  s.startOne(WOHNUNG, "5a", "learn");
  s.app.run.article("die");
  assert.equal(s.app.run.submitTyped(APARTMENT), "");
  assert.equal(ex(s, "5a").note, "ex.synonym");
  assert.equal(s.app.run.submitTyped("Wohnung"), null);
  assert.equal(view(s).fb!.correct, true);
  assert.equal(ex(s, "5a").note, "ex.synonym"); // the note stays under the answered exercise
});

test("level 5: another word of the sets that fits gets one retry with its translation open (submitTyped, otherWordRetry)", async () => {
  const h = await open();
  const ru = h.app.debug!.translations()[WOHNUNG]!;
  // the two sentences take turns (pickGapSentence avoids the last one): one translated, one not
  for (let k = 0; k < 2; k++) {
    h.startOne(WOHNUNG, "5", "learn");
    const x = ex(h, "5");
    const key = `${WOHNUNG}:${x.sentence.idx}`;
    assert.equal(h.app.run.submitTyped("Arbeit"), "");
    assert.equal(ex(h, "5").retried, true);
    if (ru[x.sentence.idx]) {
      assert.equal(ex(h, "5").note, "ex.otherWord");
      assert.deepEqual([...view(h).hints], [key]);
    } else {
      assert.equal(ex(h, "5").note, "ex.otherWordNoHint");
      assert.deepEqual([...view(h).hints], []);
    }
    assert.equal(view(h).fb, null);
    assert.equal(h.app.run.submitTyped("Arbeit"), null); // the second time it is judged
    assert.equal(view(h).fb!.correct, false);
    assert.equal(view(h).fb!.given, "Arbeit");
  }
  // 5a has no sentence: another word there is just wrong
  h.startOne(WOHNUNG, "5a", "learn");
  h.app.run.article("die");
  assert.equal(h.app.run.submitTyped("Arbeit"), null);
  assert.equal(view(h).fb!.correct, false);
  assert.equal(ex(h, "5a").retried, false);
});

test("the answer given is the article and the trimmed text (submitTyped)", async () => {
  const h = await open();
  h.startOne(WOHNUNG, "5a", "learn");
  h.app.run.article("die");
  assert.equal(h.app.run.submitTyped("  Wohnung "), null);
  const fb = view(h).fb!;
  assert.equal(fb.correct, true);
  assert.equal(fb.given, "die Wohnung");
  assert.equal(ex(h, "5a").typed, "  Wohnung ");
  // the right word with a wrong article is wrong
  h.startOne(WOHNUNG, "5a", "learn");
  h.app.run.article("das");
  h.app.run.submitTyped("Wohnung");
  assert.equal(view(h).fb!.correct, false);
  assert.equal(view(h).fb!.given, "das Wohnung");
  // level 5 asks no article: the text alone
  h.startOne(WOHNUNG, "5", "learn");
  h.app.run.submitTyped(" wohnung");
  assert.equal(view(h).fb!.correct, true);
  assert.equal(view(h).fb!.given, "wohnung");
});

test("5a: an article typed in front of the word is the pick, no tap needed, one article given (DESIGN 21)", async () => {
  const h = await open();
  // no pick: the typed article is taken, and the picker shows it
  h.startOne(WOHNUNG, "5a", "learn");
  assert.equal(h.app.run.submitTyped("die Wohnung"), null);
  assert.equal(ex(h, "5a").article, "die");
  assert.deepEqual([view(h).fb!.correct, view(h).fb!.given], [true, "die Wohnung"]);
  assert.equal(ex(h, "5a").typed, "die Wohnung");
  // a tapped pick gives way to the typed article
  h.startOne(WOHNUNG, "5a", "learn");
  h.app.run.article("der");
  h.app.run.submitTyped("Das Wohnung");
  assert.equal(ex(h, "5a").article, "das");
  assert.deepEqual([view(h).fb!.correct, view(h).fb!.given], [false, "das Wohnung"]);
  // the note asking for the article goes when the next answer types one
  h.startOne(WOHNUNG, "5a", "learn");
  h.app.run.submitTyped("Wohnung");
  assert.equal(ex(h, "5a").note, "ex.pickArticle");
  h.app.run.submitTyped("die Wohnung");
  assert.deepEqual([ex(h, "5a").note, view(h).fb!.correct], [null, true]);
  // another article (den, dem, des) is no pick: the picker decides, and the given answer has one article
  h.startOne(WOHNUNG, "5a", "learn");
  h.app.run.article("die");
  h.app.run.submitTyped("den Wohnung");
  assert.deepEqual([view(h).fb!.correct, view(h).fb!.given], [true, "die Wohnung"]);
  // a noun with two articles: either typed is right
  h.startOne(SEE, "5a", "learn");
  h.app.run.submitTyped("der See");
  assert.deepEqual([view(h).fb!.correct, view(h).fb!.given], [true, "der See"]);
});

test("a drill never forgives a wrong article (DESIGN 20.1)", async (t) => {
  const h = await harness({
    builtins: sets(),
    storage: { "da1:v2:settings": '{"sets":{"kurs-herbst":true,"verben-test":true},"forgiveArticle":true}' },
  });
  // a topic shown by level 5a (no real topic is, so the guard holds for the next one)
  const topic: D.Topic = {
    id: "test-5a",
    items: () => ["a", "b", "c", "d", "e"].map((key) => ({ key, id: WOHNUNG })),
    exercise: () => "5a",
    wordOf: (key) => key,
  };
  D.TOPICS.push(topic);
  t.after(() => void D.TOPICS.splice(D.TOPICS.indexOf(topic), 1));
  h.app.shell.route("#drills");
  h.app.run.startDrill(topic.id);
  h.app.run.article("das");
  h.app.run.submitTyped("Wohnung");
  assert.deepEqual([view(h).fb!.correct, view(h).fb!.forgiven], [false, undefined]);
  assert.equal(Object.values(h.S.drills[topic.id]!)[0]!.wrongAnswers, 1);
});

test("vowels: a letter fills the selected blank and the selection moves on; a filled blank tapped is cleared and selected; Backspace clears the one before; check judges once (fillVowel, vblank, clearVowel, checkVowels)", async () => {
  const h = await open();
  h.startOne(LONG, "2", "learn");
  const v = ex(h, "2").vowels;
  assert.equal(v.blanks.length, 4);
  assert.equal(v.sel, 0);
  const wrong = v.options.find((c) => c !== v.need[0])!;
  h.app.run.vowel(wrong);
  assert.deepEqual(v.filled, [wrong, null, null, null]);
  assert.equal(v.sel, 1);
  h.app.run.vblank(0); // a filled blank: cleared and selected
  assert.deepEqual(v.filled, [null, null, null, null]);
  assert.equal(v.sel, 0);
  h.app.run.vblank(2); // an empty one: selected
  assert.equal(v.sel, 2);
  h.app.run.vowel(v.need[2]!);
  assert.deepEqual(v.filled, [null, null, v.need[2], null]);
  assert.equal(v.sel, 3);
  h.app.run.clearVowel(); // the filled blank before the selection
  assert.deepEqual(v.filled, [null, null, null, null]);
  assert.equal(v.sel, 2);
  h.app.run.clearVowel(); // none before it: nothing
  assert.equal(v.sel, 2);
  h.app.run.vowel(wrong);
  assert.equal(v.sel, 3);
  h.app.run.checkVowels(); // empty blanks are wrong
  assert.equal(view(h).fb!.correct, false);
  assert.equal(view(h).fb!.given, X.enteredWord(v.chars, v.blanks, [null, null, wrong, null]));
  assert.ok(view(h).fb!.given!.includes("_"));
  const writes = h.writes.length;
  h.app.run.checkVowels(); // once
  h.app.run.vowel(wrong);
  assert.equal(h.writes.length, writes);
  assert.deepEqual(v.filled, [null, null, wrong, null]);

  // every blank right: right, nothing given; when all are filled the selection is gone
  h.startOne(LONG, "2", "learn");
  const r = ex(h, "2").vowels;
  for (const c of r.need) h.app.run.vowel(c);
  assert.equal(r.sel, null);
  const full = [...r.filled];
  h.app.run.vowel(r.options[0]!); // no blank left to fill
  assert.deepEqual(r.filled, full);
  h.app.run.checkVowels();
  assert.equal(view(h).fb!.correct, true);
  assert.equal(view(h).fb!.given, null);
});

test("vowels: a letter takes the case of the letter it stands for, in the blank and in the answer given (DESIGN 5, level 2)", async () => {
  const s = sample();
  for (const w of ["Uhr", "Apfel", "Österreich", "ab"])
    s.words.push({ id: w, group: "woche-01", w, ru: `по-русски ${w}`, pos: "noun" });
  const h = await harness({ builtins: [{ file: s, default: true }] });
  for (const w of ["Uhr", "Apfel", "Österreich", "ab"]) {
    // a blank is drawn at random: the word again until its first letter is one
    let v;
    do {
      h.startOne(`kurs-herbst:${w}`, "2", "learn");
      v = ex(h, "2").vowels;
    } while (v.blanks[0] !== 0);
    for (const c of v.need) h.app.run.vowel(c); // the keys are lower-case
    assert.deepEqual(
      v.filled,
      v.blanks.map((i) => [...w][i]),
    );
    assert.equal(X.enteredWord(v.chars, v.blanks, v.filled), w);
    h.app.run.checkVowels();
    assert.equal(view(h).fb!.correct, true);
  }
  // a wrong letter too, on the sheet
  h.startOne("kurs-herbst:Uhr", "2", "learn");
  h.app.run.vowel(ex(h, "2").vowels.options.find((c) => c !== "u")!);
  h.app.run.checkVowels();
  assert.match(view(h).fb!.given!, /^[AEIOÄÖÜY]hr$/);
});

test("letters: a tile fills the first free slot, a placed letter tapped frees its slot, check needs the article (tile, slot, check-tiles)", async () => {
  const h = await open();
  h.startOne(WOHNUNG, "3", "learn");
  const x = ex(h, "3");
  const tl = x.tiles;
  assert.equal(x.askArticle, true);
  // the right tile for each slot, in order
  const right = (): number[] => {
    const used = new Set<number>();
    return tl.chars.map((c) => {
      const t = tl.tiles.find((k) => !used.has(k.id) && X.same(k.ch, c))!;
      used.add(t.id);
      return t.id;
    });
  };
  const ids = right();
  h.app.run.tile(ids[1]!);
  assert.equal(tl.used[0], ids[1]); // the first free slot
  h.app.run.tile(ids[0]!);
  assert.equal(tl.used[1], ids[0]);
  h.app.run.slot(0); // frees it
  assert.equal(tl.used[0], null);
  h.app.run.tile(ids[0]!); // now into slot 0 (ids[0] is still in slot 1: a used tile does nothing)
  assert.equal(tl.used[0], null);
  h.app.run.slot(1);
  for (const id of ids) h.app.run.tile(id);
  assert.deepEqual(tl.used, ids);
  const before = JSON.stringify(h.S);
  h.app.run.checkTiles(); // no article: a toast, no answer
  assert.deepEqual(h.value(h.app.shell.state).toast, { code: "ex.pickArticle" });
  assert.equal(view(h).fb, null);
  assert.equal(JSON.stringify(h.S), before);
  h.app.run.article("der");
  h.app.run.checkTiles();
  assert.equal(view(h).fb!.correct, false); // the letters right, the article wrong
  assert.equal(view(h).fb!.given, "der Wohnung");

  h.startOne(WOHNUNG, "4", "learn");
  const t4 = ex(h, "4").tiles;
  h.app.run.article("die");
  const used = new Set<number>();
  for (const c of t4.chars) {
    const t = t4.tiles.find((k) => !used.has(k.id) && X.same(k.ch, c))!;
    used.add(t.id);
    h.app.run.tile(t.id);
  }
  h.app.run.checkTiles();
  assert.equal(view(h).fb!.correct, true);
  assert.equal(view(h).fb!.given, `die ${X.spelled(t4.used.map((id) => t4.tiles[id!]!.ch))}`);
});

test("level 2 of a word without letters is asked with level 3's tiles, and no article (DESIGN 21)", async () => {
  const s = sample();
  s.words.push({ id: "hundert", group: "woche-01", w: "100", ru: "сто", pos: "other" });
  const h = await harness({ builtins: [{ file: s, default: true }], storage: SETTINGS });
  const id = "kurs-herbst:hundert";
  h.startOne(id, "2", "learn");
  const x = ex(h, "3");
  assert.deepEqual([x.level, x.askArticle], ["2", false]);
  assert.equal(x.tiles.chars.join(""), "100");
  h.app.run.checkTiles(); // "check" waits for every slot
  assert.equal(view(h).fb, null);
  rightTiles(h);
  h.app.run.checkTiles();
  assert.deepEqual([view(h).fb!.correct, view(h).badge], [true, { kind: "level", random: false, n: "2", name: "2" }]);
  assert.equal(h.S.learn.progress[id]!.answers, 1);
  // a wrong digit is wrong
  h.startOne(id, "2", "learn");
  const t = ex(h, "3").tiles;
  const wrong = t.tiles.find((k) => k.ch !== "1")!;
  h.app.run.tile(wrong.id);
  for (const k of t.tiles) if (k.id !== wrong.id) h.app.run.tile(k.id);
  h.app.run.checkTiles();
  assert.equal(view(h).fb!.correct, false);
});

// Every letter of levels 3 and 4 put in its slot, in order.
function rightTiles(h: H): void {
  const tl = ex(h, view(h).ex!.screen as "3" | "4").tiles;
  const used = new Set<number>();
  for (const c of tl.chars) {
    const t = tl.tiles.find((k) => !used.has(k.id) && X.same(k.ch, c))!;
    used.add(t.id);
    h.app.run.tile(t.id);
  }
}

test("the view's checkable and marks: check waits for a letter or every slot; once answered each place right or wrong, as judged", async () => {
  const h = await open();
  // level 2: a letter in makes it checkable; the marks by blank, null for one left empty
  h.startOne(LONG, "2", "learn");
  const v = ex(h, "2").vowels;
  assert.deepEqual([view(h).checkable, view(h).marks], [false, null]);
  const wrong = v.options.find((c) => c !== v.need[1])!;
  h.app.run.vblank(1);
  h.app.run.vowel(wrong);
  h.app.run.vowel(v.need[2]!);
  assert.deepEqual([view(h).checkable, view(h).marks], [true, null], "no marks before the answer");
  h.app.run.checkVowels();
  assert.deepEqual(view(h).marks, [null, false, true, null]);
  assert.deepEqual(view(h).marks, X.judgeBlanks(v.filled, v.need).marks);

  // levels 3 and 4: every slot filled makes it checkable; the marks by character, null for a fixed one
  h.startOne(SEE, "3", "learn");
  assert.equal(view(h).checkable, false);
  rightTiles(h);
  assert.equal(view(h).checkable, true);
  h.app.run.article("die");
  h.app.run.checkTiles();
  assert.deepEqual([view(h).fb!.correct, view(h).marks], [true, [true, true, true]]);
  h.startOne(WOHNUNG, "3", "learn");
  const tl = ex(h, "3").tiles;
  h.app.run.tile(tl.tiles.find((k) => X.same(k.ch, "W"))!.id);
  h.app.run.dontKnow(); // the empty slots are wrong
  assert.deepEqual(view(h).marks, [true, false, false, false, false, false, false]);
  assert.equal(view(h).checkable, false);

  // other exercises have no rule and no marks
  h.startOne(WOHNUNG, "5a", "learn");
  assert.deepEqual([view(h).checkable, view(h).marks], [true, null]);
  h.app.run.dontKnow();
  assert.equal(view(h).marks, null);
});

test("a wrong article forgiven (DESIGN 20): the word right counts as right, with the article on the sheet (submitTyped, check-tiles)", async () => {
  const h = await harness({
    builtins: sets(),
    storage: { "da1:v2:settings": '{"sets":{"kurs-herbst":true,"verben-test":true},"forgiveArticle":true}' },
  });
  // 5a: typed right, the article wrong
  h.startOne(WOHNUNG, "5a", "learn");
  h.app.run.article("das");
  assert.equal(h.app.run.submitTyped("Wohnung"), null);
  let fb = view(h).fb!;
  assert.deepEqual([fb.correct, fb.given, fb.forgiven], [true, "das Wohnung", true], "right, as given");
  const sheet = view(h).sheet!;
  assert.deepEqual([sheet.tone, sheet.head, sheet.compare], ["good", "fb.right", null]);
  assert.deepEqual(sheet.notes[0], { code: "fb.article", word: "die Wohnung" }, "the note first");
  const e = h.S.learn.progress[WOHNUNG]!;
  assert.deepEqual(
    [e.answers, e.wrongAnswers, e.recentWrongBits],
    [1, 0, undefined],
    "counted right: no mistake, none of the last seven",
  );
  assert.equal(h.S.days[TODAY]!.ok, 1);

  // level 3: the letters right, the article wrong
  h.startOne(WOHNUNG, "3", "learn");
  h.app.run.article("der");
  rightTiles(h);
  h.app.run.checkTiles();
  fb = view(h).fb!;
  assert.deepEqual([fb.correct, fb.given, fb.forgiven], [true, "der Wohnung", true]);
  assert.deepEqual(view(h).sheet!.notes[0], { code: "fb.article", word: "die Wohnung" });
  // level 4, a noun with two articles: the note names both
  h.startOne(SEE, "4", "learn");
  h.app.run.article("das");
  rightTiles(h);
  h.app.run.checkTiles();
  assert.deepEqual([view(h).fb!.correct, view(h).fb!.forgiven], [true, true]);
  assert.deepEqual(view(h).sheet!.notes[0], { code: "fb.article", word: "der/die See" });

  // the article right: no note
  h.startOne(WOHNUNG, "5a", "learn");
  h.app.run.article("die");
  h.app.run.submitTyped("Wohnung");
  assert.deepEqual([view(h).fb!.correct, view(h).fb!.forgiven], [true, undefined]);
  assert.ok(!view(h).sheet!.notes.some((n) => n.code === "fb.article"));
  // the word wrong: wrong, whatever the article
  for (const a of ["das", "die"] as const) {
    h.startOne(WOHNUNG, "5a", "learn");
    h.app.run.article(a);
    h.app.run.submitTyped("Wohnnug");
    assert.deepEqual([view(h).fb!.correct, view(h).fb!.forgiven], [false, undefined], a);
    assert.equal(view(h).sheet!.compare!.right, "die Wohnung");
    assert.ok(!view(h).sheet!.notes.some((n) => n.code === "fb.article"));
  }
  // the article exercise: the article is the whole answer, always wrong when wrong
  h.startOne(SEE, "art");
  h.app.run.artAnswer("das");
  assert.deepEqual([view(h).fb!.correct, view(h).fb!.forgiven], [false, undefined]);

  // off (the default, above as well): the right word with a wrong article is wrong
  const off = await open();
  off.startOne(WOHNUNG, "3", "learn");
  off.app.run.article("der");
  rightTiles(off);
  off.app.run.checkTiles();
  assert.deepEqual([view(off).fb!.correct, view(off).fb!.forgiven], [false, undefined]);
  assert.equal(off.S.learn.progress[WOHNUNG]!.wrongAnswers, 1);
});

test("the article exercise: the tap is the answer; either article of a noun with two (art-answer)", async () => {
  const h = await open();
  for (const a of ["der", "die"] as const) {
    h.startOne(SEE, "art");
    h.app.run.artAnswer(a);
    assert.equal(ex(h, "art").article, a);
    assert.equal(view(h).fb!.correct, true);
    assert.equal(view(h).fb!.given, `${a} See`);
  }
  h.startOne(SEE, "art");
  h.app.run.artAnswer("das");
  assert.equal(view(h).fb!.correct, false);
  assert.equal(view(h).fb!.given, "das See");
  assert.equal(view(h).sheet!.compare!.right, "der/die See");
  const before = snapshot(h);
  h.app.run.artAnswer("der"); // answered
  assert.equal(snapshot(h), before);
});

test("forms choice: a pick answers the slot (fchoose)", async () => {
  const h = await open();
  h.S.learn.progress[SEIN] = word(5);
  h.startOne(SEIN, "fc", "learn");
  const x = ex(h, "fc");
  const sit = x.sit;
  const wrong = x.options.findIndex((o) => !o.ok);
  const text = x.options[wrong]!.text;
  h.app.run.fchoose(wrong);
  assert.equal(x.picked, wrong);
  assert.equal(sit.shown, true);
  assert.deepEqual(sit.results, [{ slot: sit.slots[0], ok: false, given: text }]);
  h.app.run.sitNext();
  const y = ex(h, "fc");
  assert.equal(y.picked, null);
  h.app.run.fchoose(y.options.findIndex((o) => o.ok));
  assert.equal(sit.i, 2); // right: on at once
  assert.equal(sit.results[1]!.ok, true);
});

test("forms typing: another form of the verb is wrong with a note, empty is a note, Enter on a shown slot goes on (submitSlot)", async () => {
  const h = await open();
  h.S.learn.progress[SEIN] = word(6);
  h.startOne(SEIN, "ft", "learn");
  const x = ex(h, "ft");
  const sit = x.sit;
  const days = JSON.stringify(h.S.days);
  assert.equal(h.app.run.submitSlot(" "), " ");
  assert.equal(x.note, "ex.empty");
  assert.equal(JSON.stringify(h.S.days), days); // no answer
  const conj = h.app.debug!.conj(SEIN)!;
  const other = F.conjSlots(conj)
    .map((s) => conj[s]!)
    .find((f) => !X.same(f, x.target))!;
  assert.equal(h.app.run.submitSlot(` ${other}`), null);
  assert.equal(x.verdict, "form");
  assert.equal(x.note, "ex.forms.wrongForm");
  assert.equal(x.typed, ` ${other}`);
  assert.equal(sit.shown, true);
  assert.deepEqual(sit.results, [{ slot: sit.slots[0], ok: false, given: other }]);
  assert.equal(h.app.run.submitSlot("whatever"), null); // the form is shown: Enter goes on
  assert.equal(sit.i, 1);
  assert.equal(sit.shown, false);
  assert.equal(x.note, null);
  assert.equal(x.typed, null);
  assert.equal(h.app.run.submitSlot(x.target), null);
  assert.equal(sit.i, 2);
  assert.equal(sit.results[1]!.ok, true);
  h.app.run.submitSlot("xq");
  assert.equal(x.verdict, "wrong");
  assert.equal(x.note, null);
});

test("the gaps: Enter moves to an empty later gap, a gap left empty is a note, a pair is judged together, a wrong form is marked, another verb gets a retry (submitGaps)", async () => {
  // the du slot of aufstehen: "Wann [[stehst]] du [[auf]]?"
  const h = await open();
  h.S.learn.progress[AUF] = word(7, { answers: 3 });
  h.startOne(AUF, "fs", "learn");
  const x = ex(h, "fs");
  assert.deepEqual(x.targets, ["stehst", "auf"]);
  assert.deepEqual(h.app.run.submitGaps(["stehe", ""], 0), { keep: true, focus: 1 });
  assert.equal(x.note, null);
  assert.deepEqual(h.app.run.submitGaps(["", ""], 0), { keep: true, focus: 0 }); // nothing typed yet
  assert.equal(x.note, "ex.forms.fill");
  assert.deepEqual(h.app.run.submitGaps(["", "auf"], 1), { keep: true, focus: 0 }); // the empty gap is before
  assert.deepEqual(h.app.run.submitGaps(["stehe", ""], -1), { keep: true, focus: 1 }); // no gap focused
  assert.equal(h.app.run.submitGaps([" stehe", "auf "], 1), null);
  const fb = view(h).fb!;
  assert.equal(fb.correct, false);
  assert.equal(fb.given, "stehe … auf");
  assert.equal(fb.wrongForm, true);
  assert.deepEqual(x.typedGaps, [" stehe", "auf "]);
  assert.deepEqual(view(h).sheet!.notes[0], { code: "ex.forms.wrongForm" });

  // the right pair
  const r = await open();
  r.S.learn.progress[AUF] = word(7, { answers: 3 });
  r.startOne(AUF, "fs", "learn");
  r.app.run.submitGaps(["Stehst", "auf"], -1);
  assert.equal(view(r).fb!.correct, true);
  assert.equal(view(r).fb!.wrongForm, false);

  // another verb in the gaps: one retry, the translation open and the bulb at its first stage
  const o = await open();
  o.S.learn.progress[AUF] = word(7, { answers: 3 });
  o.startOne(AUF, "fs", "learn");
  const y = ex(o, "fs");
  assert.deepEqual(o.app.run.submitGaps(["fährst", "zurück"], 1), { keep: false, focus: 0 });
  assert.equal(y.retried, true);
  assert.equal(y.infOpen, false);
  assert.equal(y.note, "ex.otherWord");
  assert.deepEqual([...view(o).hints], [`${AUF}:${y.sentence!.idx}`]);
  assert.equal(view(o).fb, null);
  assert.equal(o.app.run.submitGaps(["fährst", "zurück"], 1), null); // judged the second time
  assert.equal(view(o).fb!.correct, false);
  assert.equal(view(o).fb!.wrongForm, false);
  // a part of this verb is no other verb: judged at once
  const p = await open();
  p.S.learn.progress[AUF] = word(7, { answers: 3 });
  p.startOne(AUF, "fs", "learn");
  assert.equal(p.app.run.submitGaps(["fährst", "auf"], 1), null);
  assert.equal(ex(p, "fs").retried, false);

  // one gap: an empty one is "empty"
  const s = await open();
  s.S.learn.progress[SEIN] = word(7);
  s.startOne(SEIN, "fs", "learn");
  const z = ex(s, "fs");
  assert.equal(z.targets.length, 1);
  assert.deepEqual(s.app.run.submitGaps([" "], 0), { keep: true, focus: 0 });
  assert.equal(z.note, "ex.empty");
});

test("ich of a verb on -eln or -ern: either spelling is right on level 4a, in the forms drill and in a sentence (DESIGN 11.2)", async () => {
  const present = (ich: string, wir: string) => {
    const [stem, prefix = ""] = wir
      .replace(/n( |$)/, " ")
      .trim()
      .split(" ");
    const form = (end: string) => `${stem}${end} ${prefix}`.trim();
    return { ich, du: form("st"), er: form("t"), wir, ihr: form("t") };
  };
  const v = formsSet();
  const verb = (id: string, conj: ReturnType<typeof present>, sentence: string) =>
    v.words.push({ ...v.words[0]!, id, w: id, ru: `по-русски ${id}`, forms: [], conj, ex: [[sentence]] });
  verb("klingeln", present("klingle", "klingeln"), "Ich [[klingle]] zweimal.");
  verb("wandern", present("wandere", "wandern"), "Ich [[wandere]] gern.");
  verb("weiterfeiern", present("feiere weiter", "feiern weiter"), "Ich [[feiere]] heute [[weiter]].");
  const start = async (id: string, step: number) => {
    const h = await harness({ builtins: [{ file: v, default: true }], storage: SETTINGS });
    h.S.learn.progress[`verben-test:${id}`] = word(step, step === 7 ? { intervalDays: 3, due: TODAY } : {});
    return h;
  };
  // level 4a: ich is klingeln's one person that is asked
  for (const [typed, verdict] of [
    ["klingle", true],
    ["klingele", true],
    ["klingel", false],
    ["klinglest", false],
  ] as const) {
    const h = await start("klingeln", 6);
    h.startOne("verben-test:klingeln", "ft", "learn");
    assert.deepEqual([ex(h, "ft").target, ex(h, "ft").sit.slots], ["klingle", ["ich"]]);
    h.app.run.submitSlot(typed);
    assert.equal(ex(h, "ft").sit.results[0]!.ok, verdict, typed);
  }
  // the drill asks every person; ich in the other spelling
  const d = await start("klingeln", 7);
  d.app.shell.route("#drills");
  d.app.run.startDrill("forms");
  for (let i = 0; ex(d, "ft").slot !== "ich"; i++) {
    assert.ok(i < 10, "ich comes round");
    d.app.run.submitSlot(ex(d, "ft").target);
    d.app.run.next();
  }
  d.app.run.submitSlot("klingele");
  assert.equal(view(d).fb!.correct, true);
  // a sentence, one gap and two
  for (const [id, typed, ok] of [
    ["klingeln", ["Klingele"], true],
    ["klingeln", ["klingel"], false],
    ["wandern", ["wandre"], true],
    ["weiterfeiern", ["feire", "weiter"], true],
    ["weiterfeiern", ["feire", "wieder"], false],
  ] as const) {
    const h = await start(id, 7);
    h.startOne(`verben-test:${id}`, "fs", "learn");
    h.app.run.submitGaps(typed, 0);
    assert.equal(view(h).fb?.correct, ok, typed.join(" … "));
  }
});

test("the verb's bulb: the translation, then the infinitive, then the translation closes; one stage without a translation (openFormsHint, DESIGN 18)", async () => {
  const h = await open();
  h.S.learn.progress[SEIN] = word(7);
  h.startOne(SEIN, "fs", "learn");
  const x = ex(h, "fs");
  const key = `${SEIN}:${x.sentence!.idx}`;
  const tr = () => view(h).hints.has(key);
  assert.ok(h.app.debug!.translations()[SEIN]![x.sentence!.idx]);
  assert.deepEqual([tr(), x.infOpen], [false, false]);
  h.app.run.formsHint();
  assert.deepEqual([tr(), x.infOpen], [true, false]);
  h.app.run.formsHint();
  assert.deepEqual([tr(), x.infOpen], [true, true]);
  h.app.run.formsHint(); // used up: the translation closes, the infinitive stays
  assert.deepEqual([tr(), x.infOpen], [false, true]);
  h.app.run.formsHint(); // and opens again
  assert.deepEqual([tr(), x.infOpen], [true, true]);

  h.S.learn.progress[HABEN] = word(7);
  h.startOne(HABEN, "fs", "learn");
  const y = ex(h, "fs");
  assert.ok(y.sentence);
  assert.equal(h.app.debug!.translations()[HABEN], undefined);
  const settings = JSON.stringify(h.S.settings);
  h.app.run.formsHint();
  assert.equal(y.infOpen, true);
  assert.deepEqual([...view(h).hints], []);
  h.app.run.formsHint(); // used up
  assert.equal(y.infOpen, true);
  assert.deepEqual([...view(h).hints], []);
  assert.equal(JSON.stringify(h.S.settings), settings, "no translation: the switch stays as it was");
});

test("disabled buttons do nothing: a used tile, check with nothing filled or a slot empty, a choice after the answer (click handler)", async () => {
  const h = await open();
  const same = (fn: () => void): void => {
    const before = snapshot(h);
    fn();
    assert.equal(snapshot(h), before);
  };
  // letters: a used tile, a slot with nothing in it or a fixed one, check with a slot empty
  h.startOne(WOHNUNG, "3", "learn");
  const tl = ex(h, "3").tiles;
  h.app.run.tile(tl.tiles[0]!.id);
  same(() => h.app.run.tile(tl.tiles[0]!.id));
  same(() => h.app.run.tile(99));
  same(() => h.app.run.slot(1));
  same(() => h.app.run.slot(99));
  h.app.run.article("die");
  same(() => h.app.run.checkTiles());
  // vowels: check with nothing filled; a key that is not on the keyboard; a blank that is not there
  h.startOne(LONG, "2", "learn");
  const v = ex(h, "2").vowels;
  same(() => h.app.run.checkVowels());
  same(() => h.app.run.vowel("q"));
  same(() => h.app.run.vblank(9));
  same(() => h.app.run.vblank(-1));
  // a choice after the answer, and every input of another screen
  h.startOne(WOHNUNG, "1", "learn");
  h.app.run.choose(0);
  assert.ok(view(h).fb);
  same(() => h.app.run.choose(1));
  same(() => h.app.run.submitTyped("Wohnung"));
  h.startOne(WOHNUNG, "1", "learn");
  same(() => {
    assert.equal(h.app.run.submitTyped("Wohnung"), null);
    assert.equal(h.app.run.submitSlot("bin"), null);
    assert.equal(h.app.run.submitGaps(["bin"], 0), null);
    h.app.run.vowel(v.options[0]!);
    h.app.run.vblank(0);
    h.app.run.clearVowel();
    h.app.run.checkVowels();
    h.app.run.tile(0);
    h.app.run.slot(0);
    h.app.run.checkTiles();
    h.app.run.article("die"); // level 1 asks no article
    h.app.run.artAnswer("die");
    h.app.run.fchoose(0);
    h.app.run.formsHint();
    h.app.run.gapHint();
  });
  // the typed answer after the sheet opened
  h.startOne(WOHNUNG, "5", "learn");
  h.app.run.dontKnow();
  same(() => {
    assert.equal(h.app.run.submitTyped("Wohnung"), null);
    h.app.run.article("die");
  });
  // the gaps after the answer
  h.S.learn.progress[SEIN] = word(7);
  h.startOne(SEIN, "fs", "learn");
  h.app.run.dontKnow();
  same(() => assert.equal(h.app.run.submitGaps([""], 0), null));
  // the forms typing in a sitting's choice
  h.S.learn.progress[SEIN] = word(5);
  h.startOne(SEIN, "fc", "learn");
  same(() => assert.equal(h.app.run.submitSlot("bin"), null));
});

test("a gap's sentence carries its text and translation, as the screen shows them (sentenceBlock, formsHintBlock, ruOf)", async () => {
  const h = await open();
  const examples = h.app.debug!.examples();
  const ru = h.app.debug!.translations();
  // level 5: the two sentences of Wohnung take turns, the first translated, the second not
  const seen = new Set<number>();
  for (let k = 0; k < 2; k++) {
    h.startOne(WOHNUNG, "5", "learn");
    const s = ex(h, "5").sentence;
    seen.add(s.idx);
    assert.equal(s.text, examples[WOHNUNG]![s.idx]);
    assert.equal(s.ru, ru[WOHNUNG]![s.idx] ?? null);
    assert.deepEqual(s.parts, X.parseSentence(s.text));
  }
  assert.deepEqual([...seen].sort(), [0, 1]);
  assert.equal(ru[WOHNUNG]![0], "Квартира большая.");
  // a verb's gaps: translated (sein), and a verb whose sentences have none (haben)
  h.S.learn.progress[SEIN] = word(7);
  h.startOne(SEIN, "fs", "learn");
  const x = ex(h, "fs").sentence!;
  assert.equal(x.text, examples[SEIN]![x.idx]);
  assert.ok(x.ru);
  assert.equal(x.ru, ru[SEIN]![x.idx]);
  h.S.learn.progress[HABEN] = word(7);
  h.startOne(HABEN, "fs", "learn");
  const y = ex(h, "fs").sentence!;
  assert.equal(y.text, examples[HABEN]![y.idx]);
  assert.equal(y.ru, null);
});
