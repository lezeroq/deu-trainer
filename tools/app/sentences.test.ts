// Sentence cards in the run (DESIGN 15; src/app/catalog.ts, exercise.ts, run.ts, feedback.ts): the path 0 → 5 with
// right answers, a missed review back to level 4, typos carried to the sheet, the options of level 1, the blanks of
// level 3 and the badge. The harness serves tools/fixtures/sentence-set.json next to the sample set.
// Usage: node --import ./tools/ts-register.mjs --test tools/app/sentences.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import type { Exercise } from "../../src/app/exercise.ts";
import type { RunView } from "../../src/app/run.ts";
import * as E from "../../src/domain/engine.ts";
import * as X from "../../src/domain/exercises.ts";
import { ago, memory, sample, sentenceSet, TODAY } from "../test-helpers.ts";
import type { SetFileJson } from "../test-helpers.ts";
import { harness } from "./harness.ts";
import type { H, HarnessOptions } from "./harness.ts";

const SET = "saetze-test";
const LONG = `${SET}:uebernachten`; // "Ich möchte in meiner Wohnung übernachten." (6 words)
const RUF = `${SET}:ruf-mich-an`; // "Ruf mich bitte an!" (4 words)
const BOTH = { "da1:v2:settings": `{"sets":{"kurs-herbst":true,"${SET}":true}}` };
type Of<S extends Exercise["screen"]> = Extract<Exercise, { screen: S }>;

const boot = (o: HarnessOptions = {}): Promise<H> =>
  harness({
    storage: BOTH,
    builtins: [
      { file: sample(), default: true },
      { file: sentenceSet(), default: true },
    ],
    ...o,
  });
const view = (h: H): RunView => h.value(h.app.run.state)!;
const exOf = <S extends Exercise["screen"]>(h: H, screen: S): Of<S> => {
  const ex = view(h).ex!;
  assert.equal(ex.screen, screen);
  return ex as Of<S>;
};
const wordOf = (h: H, id: string) => h.app.debug!.byId(id)!;
const ruOf = (set: SetFileJson, ids: string[]): string[] =>
  set.words.filter((w) => ids.includes(`${set.id}:${w.id}`)).map((w) => w.ru);

// The right answer to the exercise on the screen, by its own commands.
function answerRight(h: H): void {
  const ex = view(h).ex!;
  const w = ex.word.w;
  if (ex.screen === "0") h.app.run.cardNext();
  else if (ex.screen === "sc") h.app.run.choose(ex.options.findIndex((o) => o.ok));
  else if (ex.screen === "so") {
    for (const word of X.sentenceWords(w)) {
      const i = ex.order.tiles.findIndex((t, k) => t === word && !ex.order.used.includes(k));
      h.app.run.orderTile(i);
    }
    h.app.run.checkOrder();
  } else if (ex.screen === "sg") {
    const words = X.sentenceWords(w);
    assert.equal(
      h.app.run.submitBlanks(
        ex.blanks.map((i) => words[i]!),
        -1,
      ),
      null,
    );
  } else if (ex.screen === "sh" || ex.screen === "sw") assert.equal(h.app.run.submitSentence(w), null);
  else assert.fail(`not a sentence card's screen: ${ex.screen}`);
}

test("pos 'sentence' alone makes a sentence card: a stray conj makes no verb of it", async () => {
  const set = sentenceSet();
  const h = await boot({
    builtins: [
      { file: sample(), default: true },
      { file: { ...set, words: [{ ...set.words[0]!, conj: { ich: "möchte", du: "möchtest" } }] }, default: true },
    ],
  });
  h.app.debug!.setLevel(LONG, 1);
  h.app.run.start("learn");
  const ex = exOf(h, "sc");
  assert.equal(ex.id, LONG);
  assert.equal(ex.forms, false);
});

test("a sentence card goes 0 → 5 with right answers, one exercise per level; one right sw learns it", async () => {
  const h = await boot();
  const want = ["0", "sc", "so", "sg", "sh", "sw"];
  for (let s = 0; s <= 5; s++) {
    if (view(h)) h.app.run.close();
    h.app.debug!.setLevel(LONG, s);
    h.app.run.start("learn");
    const ex = view(h).ex!;
    assert.equal(ex.id, LONG);
    assert.equal(ex.level, want[s]);
    assert.equal(ex.screen, want[s]);
    assert.equal(ex.askArticle, false);
    answerRight(h);
    const e = h.S.learn.progress[LONG]!;
    if (s === 0) {
      assert.equal(e.step, 1);
      continue;
    }
    const v = view(h);
    assert.equal(v.fb!.correct, true, `step ${s}`);
    assert.equal(v.sheet!.head, "fb.right");
    assert.equal(v.sheet!.compare, null);
    assert.equal(v.sheet!.typos, null);
    assert.equal(v.sheet!.sentence, null); // a sentence card has no examples
    if (s < 5) assert.equal(e.step, s + 1, `step ${s} → ${s + 1}`);
    else {
      assert.equal(e.step, 5);
      assert.ok(e.intervalDays >= 1, "learned");
      assert.deepEqual(v.sheet!.notes, [{ code: "fb.sentenceCompleted", days: e.intervalDays }]);
    }
    if (s === 4) assert.deepEqual(v.sheet!.notes, [{ code: "fb.sentenceEntered" }]);
  }
});

test("'I know this' marks a sentence card's toast as a sentence's (ui quotes it)", async () => {
  const h = await boot();
  h.startOne(LONG, "sw", "learn");
  h.app.run.knowNow();
  const e = h.S.learn.progress[LONG]!;
  assert.deepEqual(h.value(h.app.shell.state).toast, {
    code: "known.toast",
    word: "Ich möchte in meiner Wohnung übernachten.",
    days: e.intervalDays,
    undo: "known",
    sentence: true,
  });
});

test("the badge: the level through levelOf, the exercise's name; RANDOM level 5", async () => {
  const h = await boot();
  h.app.debug!.setLevel(LONG, 2);
  h.app.run.start("learn");
  assert.deepEqual(view(h).badge, { kind: "level", random: false, n: "2", name: "so" });
  h.app.run.close();
  h.app.debug!.setLevel(LONG, 0);
  h.app.run.start("learn");
  assert.deepEqual(view(h).badge, { kind: "level", random: false, n: "0", name: "0" });
  h.app.run.close();
  h.startOne(LONG, "sw", "random");
  assert.deepEqual(view(h).badge, { kind: "level", random: true, n: "5", name: "sw" });
});

test("a missed review drops to level 4 (two wrong answers), the sheet says so", async () => {
  const h = await boot();
  h.S.learn.progress[LONG] = { ...E.fresh(0), step: 5, intervalDays: 3, due: TODAY, answers: 6, ...memory(ago(3)) };
  h.app.run.start("learn"); // it wakes, at its review stage
  h.app.run.close();
  assert.equal(h.S.learn.progress[LONG]?.due, null);
  h.app.debug!.again(LONG);
  h.app.run.start("learn");
  exOf(h, "sw");
  assert.equal(h.app.run.submitSentence("Ich habe es eilig."), null);
  assert.equal(view(h).fb!.correct, false);
  assert.deepEqual(view(h).sheet!.compare, {
    given: "Ich habe es eilig.",
    right: "Ich möchte in meiner Wohnung übernachten.",
    lang: "de",
  });
  h.app.debug!.again(LONG);
  h.app.run.next();
  exOf(h, "sw");
  h.app.run.dontKnow();
  const v = view(h);
  assert.equal(v.fb!.res.dropped, true);
  assert.equal(h.S.learn.progress[LONG]?.step, 4);
  assert.deepEqual(v.sheet!.notes, [{ code: "fb.sentenceDropped" }]);
  h.app.run.close();
  h.app.debug!.again(LONG);
  h.app.run.start("learn");
  assert.equal(exOf(h, "sh").hint, "I__ m_____ i_ m_____ W______ ü__________.");
});

test("typed: case, umlauts and punctuation free; typos within the limit are right and reach the sheet", async () => {
  const h = await boot();
  h.startOne(LONG, "sw", "learn");
  assert.equal(h.app.run.submitSentence("   "), "   ", "empty: a note, the text kept");
  assert.equal(exOf(h, "sw").note, "ex.empty");
  assert.equal(view(h).fb, null);
  assert.equal(h.app.run.submitSentence("ich mochte in meiner wonung uebernachten"), null);
  const v = view(h);
  assert.equal(v.fb!.correct, true);
  assert.deepEqual(v.fb!.typos, [1, 4]);
  assert.deepEqual(v.sheet!.typos, { words: [1, 4], given: "ich mochte in meiner wonung uebernachten" });
  assert.equal(v.sheet!.compare, null);
  assert.equal(exOf(h, "sw").typed, "ich mochte in meiner wonung uebernachten");

  // without typos: no marks
  h.startOne(RUF, "sh", "learn");
  h.app.run.submitSentence("ruf mich bitte an");
  assert.equal(view(h).sheet!.typos, null);
  // a wrong answer lists no typos, even where some words had one
  h.startOne(RUF, "sw", "learn");
  h.app.run.submitSentence("ruf mihc bite");
  assert.equal(view(h).fb!.correct, false);
  assert.equal(view(h).sheet!.typos, null);
  assert.deepEqual(view(h).sheet!.compare, { given: "ruf mihc bite", right: "Ruf mich bitte an!", lang: "de" });
});

test("level 1: the right translation and two of the other enabled sentence cards, never a word's", async () => {
  const off = {
    "da1:v2:settings": `{"sets":{"kurs-herbst":true,"${SET}":true},"groupsOff":{"${SET}:ausdruecke-2":true}}`,
  };
  const set = sentenceSet();
  const others = ruOf(set, [`${SET}:kommst-du-mit`, RUF]);
  for (let seed = 1; seed <= 6; seed++) {
    const h = await boot({ storage: off, seed });
    h.startOne(LONG, "sc", "learn");
    const ex = exOf(h, "sc");
    const texts = ex.options.map((o) => o.text);
    assert.equal(texts.length, 3);
    assert.equal(new Set(texts).size, 3);
    assert.deepEqual(
      ex.options.filter((o) => o.ok).map((o) => o.text),
      [wordOf(h, LONG).ru],
    );
    assert.deepEqual(texts.filter((t) => t !== wordOf(h, LONG).ru).sort(), [...others].sort(), "only enabled cards");
  }
  // the pick is the answer: wrong, with the pick given
  const h = await boot({ storage: off });
  h.startOne(LONG, "sc", "learn");
  const ex = exOf(h, "sc");
  const wrong = ex.options.findIndex((o) => !o.ok);
  h.app.run.choose(wrong);
  assert.equal(ex.picked, wrong);
  assert.equal(view(h).fb!.correct, false);
  assert.equal(view(h).fb!.given, ex.options[wrong]!.text);
});

test("level 1: always three different options; too few different cards are filled up from the other words", async () => {
  const set = sentenceSet();
  const words = sample().words.map((w) => w.ru);
  const level1 = async (cards: SetFileJson["words"]): Promise<string[]> => {
    const h = await boot({
      builtins: [
        { file: sample(), default: true },
        { file: { ...set, words: cards }, default: true },
      ],
    });
    h.startOne(LONG, "sc", "learn");
    const ex = exOf(h, "sc");
    const texts = ex.options.map((o) => o.text);
    assert.equal(texts.length, 3, texts.join(" | "));
    assert.equal(new Set(texts.map((t) => X.norm(t))).size, 3, texts.join(" | "));
    assert.deepEqual(
      ex.options.filter((o) => o.ok).map((o) => o.text),
      [set.words[0]!.ru],
    );
    return texts.filter((t) => t !== set.words[0]!.ru);
  };
  // one other card: it and one other word
  const one = await level1(set.words.slice(0, 2));
  assert.ok(one.includes(set.words[1]!.ru) && one.some((t) => words.includes(t)), one.join(" | "));
  // the only other card has the same translation (Review Focus 4): two other words
  const same = await level1([set.words[0]!, { ...set.words[1]!, ru: set.words[0]!.ru }]);
  assert.ok(
    same.every((t) => words.includes(t)),
    same.join(" | "),
  );
  // a lone card: two other words
  const lone = await level1(set.words.slice(0, 1));
  assert.ok(
    lone.every((t) => words.includes(t)),
    lone.join(" | "),
  );
});

test("level 1, wrong: the sheet sets the Russian pick against the Russian translation", async () => {
  const h = await boot();
  h.startOne(LONG, "sc", "learn");
  const ex = exOf(h, "sc");
  const wrong = ex.options.findIndex((o) => !o.ok);
  h.app.run.choose(wrong);
  assert.deepEqual(view(h).sheet!.compare, {
    given: ex.options[wrong]!.text,
    right: wordOf(h, LONG).ru,
    lang: "ru",
  });
  // every other answer is German
  h.startOne(LONG, "sw", "learn");
  h.app.run.submitSentence("Hund");
  assert.equal(view(h).sheet!.compare!.lang, "de");
});

test("a sentence card is no option of a word's level 1 and no word a tapped token finds", async () => {
  const sentences = sentenceSet().words.map((w) => w.w);
  for (let seed = 1; seed <= 5; seed++) {
    const h = await boot({ seed });
    for (const w of h.app.debug!.words().filter((x) => !X.isSentence(x))) {
      h.startOne(w.id, "1", "learn");
      for (const o of exOf(h, "1").options) assert.ok(!sentences.includes(o.text), `${w.w}: ${o.text}`);
    }
  }
  const h = await boot();
  for (const token of ["Wohnung", "möchte", "Kommst", "bitte", "übernachten"])
    assert.ok(
      h.app.debug!.lookup(token).every((id) => !id.startsWith(`${SET}:`)),
      `${token}: ${h.app.debug!.lookup(token).join()}`,
    );
});

test("level 2: tiles tapped into order, a placed one taps back; check waits for every tile", async () => {
  const h = await boot();
  h.startOne(RUF, "so", "learn");
  const ex = exOf(h, "so");
  assert.deepEqual([...ex.order.tiles].sort(), ["Ruf", "an", "bitte", "mich"]);
  assert.equal(ex.order.end, "!");
  assert.notDeepEqual(ex.order.tiles, ["Ruf", "mich", "bitte", "an"]);
  h.app.run.orderTile(0);
  assert.deepEqual(ex.order.used, [0, null, null, null]);
  h.app.run.orderTile(0); // a placed tile is used up
  assert.deepEqual(ex.order.used, [0, null, null, null]);
  h.app.run.checkOrder(); // not every tile placed
  assert.deepEqual([view(h).fb, view(h).checkable], [null, false]);
  h.app.run.orderSlot(0);
  assert.deepEqual(ex.order.used, [null, null, null, null]);
  // every tile in the order it stands: wrong, with the order given
  for (let i = 0; i < 4; i++) h.app.run.orderTile(i);
  assert.deepEqual([view(h).checkable, view(h).marks], [true, null]);
  h.app.run.checkOrder();
  assert.equal(view(h).fb!.correct, false);
  assert.equal(view(h).fb!.given, `${ex.order.tiles.join(" ")}!`);
  // the marks: each slot's word against the sentence's word there
  const words = ["Ruf", "mich", "bitte", "an"];
  assert.deepEqual(
    view(h).marks,
    ex.order.tiles.map((t, i) => t === words[i]),
  );
  // a slot left empty has no mark ("don't know")
  h.startOne(RUF, "so", "learn");
  const o = exOf(h, "so").order;
  h.app.run.orderTile(o.tiles.indexOf("Ruf"));
  h.app.run.dontKnow();
  assert.deepEqual(view(h).marks, [true, null, null, null]);
  h.app.run.orderSlot(1); // locked with the sheet
  assert.deepEqual(ex.order.used, [0, 1, 2, 3]);
});

test("level 3: 1 blank up to 4 words, else 2, other words next time; each typed word checked with typos", async () => {
  const h = await boot();
  h.startOne(RUF, "sg", "learn");
  assert.equal(exOf(h, "sg").blanks.length, 1);
  h.startOne(LONG, "sg", "learn");
  const first = exOf(h, "sg").blanks;
  assert.equal(first.length, 2);
  h.startOne(LONG, "sg", "learn");
  const second = exOf(h, "sg").blanks;
  assert.ok(!second.some((i) => first.includes(i)), `${first.join()} then ${second.join()}`);
  const words = X.sentenceWords(wordOf(h, LONG).w);
  // an empty blank: a note and the focus there, nothing counted
  assert.deepEqual(h.app.run.submitBlanks([words[second[0]!]!, ""], 0), { keep: true, focus: 1 });
  assert.deepEqual(h.app.run.submitBlanks(["", ""], -1), { keep: true, focus: 0 });
  assert.equal(exOf(h, "sg").note, "ex.forms.fill");
  assert.equal(view(h).fb, null);
  // one typo in the second blank: right, the word marked
  const typo = (w: string): string => w.slice(0, -2) + w.at(-1) + w.at(-2);
  assert.equal(h.app.run.submitBlanks([words[second[0]!]!, typo(words[second[1]!]!)], 1), null);
  const v = view(h);
  assert.equal(v.fb!.correct, true);
  assert.deepEqual(v.fb!.typos, [second[1]]);
  const given = words.map((w, i) => (i === second[1] ? typo(w) : w)).join(" ") + ".";
  assert.deepEqual(v.sheet!.typos, { words: [second[1]], given });
  assert.deepEqual(exOf(h, "sg").typedBlanks, [words[second[0]!]!, typo(words[second[1]!]!)]);
  // a wrong word: wrong, the sentence as typed against the right one
  h.startOne(RUF, "sg", "learn");
  const b = exOf(h, "sg").blanks[0]!;
  h.app.run.submitBlanks(["Hund"], -1);
  const ruf = X.sentenceWords("Ruf mich bitte an!").map((w, i) => (i === b ? "Hund" : w));
  assert.deepEqual(view(h).sheet!.compare, { given: `${ruf.join(" ")}!`, right: "Ruf mich bitte an!", lang: "de" });
});
