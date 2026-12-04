// Answer comparison and exercise building (src/domain/exercises.ts, DESIGN 7 and 13): judging, vowel blanks,
// letter tiles, distractors, sentences, articles.
// Usage: node --import ./tools/ts-register.mjs --test tools/domain/exercises.test.ts   (or `make test`)
process.env.TZ = "Europe/Berlin"; // as every domain test (the engine's and statistics' dates cross the time switches)

import assert from "node:assert/strict";
import test from "node:test";
import * as E from "../../src/domain/engine.ts";
import * as X from "../../src/domain/exercises.ts";
import type { Word } from "../../src/domain/types.ts";

/* ---------------- answer comparison ---------------- */

test("comparison ignores case, accepts ae/oe/ue/ss and typographic spaces, apostrophes and hyphens", () => {
  assert.ok(X.same("Tag", "tag"));
  assert.ok(X.same("Strasse", "Straße"));
  assert.ok(X.same("schoen", "schön"));
  assert.ok(X.same("MUELLER", "Müller"));
  assert.ok(X.same("Wie geht’s dir", "Wie geht's dir"));
  assert.ok(X.same("E‑Mail", "E-Mail"), "non-breaking hyphen");
  assert.ok(X.same("Guten Tag", "Guten Tag"));
  assert.ok(X.same("  guten   tag! ", "Guten Tag"));
  assert.ok(!X.same("Tage", "Tag"));
  assert.ok(!X.same("schon", "schön"));
});

test("judge: ok, right word in another form, synonym, wrong, empty", () => {
  const tag = { id: "w1", w: "Tag", pos: "noun", a: ["der"] };
  const sein = { id: "w2", w: "sein", pos: "verb" };
  assert.equal(X.judge("Tage", { target: "Tage", word: tag, forms: ["Tag", "Tage", "Tagen"] }), "ok");
  assert.equal(X.judge("tag", { target: "Tage", word: tag, forms: [] }), "form", "base form for a plural gap");
  assert.equal(X.judge("Tagen", { target: "Tage", word: tag, forms: ["Tagen"] }), "form");
  assert.equal(X.judge("ist", { target: "bin", word: sein, forms: ["sein", "bin", "ist"] }), "form");
  assert.equal(X.judge("der Tag", { target: "Tag", word: tag }), "ok", "a typed article is ignored for nouns");
  const others = [{ w: "prima", forms: [] }, { w: "toll" }];
  const super_ = { id: "w3", w: "super", pos: "adj" };
  assert.equal(X.judge("Prima", { target: "super", word: super_, others }), "synonym");
  assert.equal(X.judge("Nacht", { target: "Tag", word: tag, forms: ["Tage"], others }), "wrong");
  assert.equal(X.judge("  ", { target: "Tag", word: tag }), "empty");
});

/* ---------------- exercises ---------------- */

// A word with the fields the exercises read.
type TestWord = Pick<Word, "id" | "w" | "a" | "pl" | "fem" | "ru" | "pos">;
const W = (w: string, extra: Partial<TestWord> = {}): TestWord => ({
  id: w,
  w,
  a: [],
  pl: null,
  fem: null,
  ru: w,
  pos: "noun",
  ...extra,
});

test("vowel blanking: 2 / 3 / 4 blanks by length, never more than there are vowels, at least 1", () => {
  const rng = E.seeded(11);
  const cases: [string, number][] = [
    ["Tag", 1],
    ["Name", 2],
    ["Hallo", 2],
    ["Schule", 2],
    ["Familie", 3],
    ["Wohnort", 2],
    ["Telefonnummer", 4],
    ["Sehenswürdigkeit", 4],
    ["siebenundzwanzigst", 4],
    ["Auf Wiederhören", 4],
    ["SMS", 1],
  ];
  for (const [w, n] of cases) {
    for (let i = 0; i < 20; i++) {
      const b = X.blankVowels(w, rng);
      assert.equal(b.blanks.length, n, w);
      assert.deepEqual(
        b.blanks,
        [...b.blanks].sort((x, y) => x - y),
      );
      assert.deepEqual(
        b.need,
        b.blanks.map((p) => [...w][p]!.toLowerCase()),
      );
      assert.ok(
        b.need.every((c) => b.options.includes(c)),
        "every needed letter has a button",
      );
      assert.ok(b.options.length <= 6 && new Set(b.options).size === b.options.length);
      if (w !== "SMS") assert.ok(b.blanks.every((p) => X.VOWELS.includes([...w][p]!.toLowerCase())));
    }
  }
  assert.equal(X.blankVowels("Ärger", rng).options.length, 6);
});

test("vowels: blanks filled in any order, judged once: right only when every blank holds its letter", () => {
  const need = ["e", "u", "i"];
  assert.deepEqual(X.judgeBlanks(["e", "u", "i"], need), { ok: true, marks: [true, true, true] });
  assert.deepEqual(X.judgeBlanks(["E", "u", "i"], need).ok, true, "any case");
  assert.deepEqual(X.judgeBlanks(["e", "o", "i"], need), { ok: false, marks: [true, false, true] });
  assert.deepEqual(X.judgeBlanks(["e", null, "i"], need), { ok: false, marks: [true, null, true] }, "an empty blank");
  // the next blank to fill: after the one just filled, wrapping round; null when all are filled
  assert.equal(X.nextEmpty([null, null, null]), 0);
  assert.equal(X.nextEmpty(["e", null, null], 0), 1);
  assert.equal(X.nextEmpty(["e", null, "i"], 2), 1, "wraps round to an earlier empty blank");
  assert.equal(X.nextEmpty(["e", "u", "i"], 1), null);
  // what was entered, empty blanks as "_"
  const { chars, blanks } = { chars: [..."Name"], blanks: [1, 3] };
  assert.equal(X.enteredWord(chars, blanks, ["a", null]), "Nam_");
  assert.equal(X.enteredWord(chars, blanks, ["o", "e"]), "Nome");
});

test("letter tiles: phrase spaces and hyphens fixed, tiles are the letters, level 4 adds 2–4 foreign letters", () => {
  const rng = E.seeded(4);
  const t3 = X.buildTiles("Auf Wiederhören", rng);
  assert.equal(t3.slots[3], " ");
  assert.equal(t3.tiles.length, 14);
  assert.deepEqual(t3.tiles.map((x) => x.ch).sort(), [..."AufWiederhören"].sort());
  const t = X.buildTiles("E-Mail-Adresse", rng);
  assert.deepEqual(
    t.slots.map((s, i) => (s === null ? null : i)).filter((x) => x !== null),
    [1, 6],
  );
  for (const [w, n] of [
    ["Tag", 2],
    ["Schule", 3],
    ["Sehenswürdigkeit", 4],
  ] as [string, number][]) {
    for (let i = 0; i < 20; i++) {
      const t4 = X.buildTiles(w, rng, true);
      const extra = t4.tiles.length - [...w].length;
      assert.equal(extra, n, w);
      const letters = new Set(w.toLowerCase());
      const counts: Record<string, number> = {};
      for (const x of t4.tiles) counts[x.ch] = (counts[x.ch] || 0) + 1;
      for (const c of w) counts[c]!--;
      const foreign = Object.entries(counts).flatMap(([c, k]) => Array<string>(k).fill(c));
      assert.equal(foreign.length, n);
      assert.ok(
        foreign.every((c) => !letters.has(c)),
        // eslint-disable-next-line @typescript-eslint/restrict-template-expressions -- the letters, comma-separated
        `${foreign} not in ${w}`,
      );
    }
  }
  assert.notEqual(
    X.buildTiles("ab", E.seeded(1))
      .tiles.map((x) => x.ch)
      .join(""),
    "ab",
    "never in order",
  );
});

test("built word: right when the slots spell the answer, any case", () => {
  assert.ok(X.tilesRight([..."Tag"], "Tag"));
  assert.ok(X.tilesRight(["t", "a", "g"], "Tag"));
  assert.ok(!X.tilesRight(["T", "g", "a"], "Tag"));
  assert.ok(!X.tilesRight(["T", null, "g"], "Tag"));
  assert.ok(X.tilesRight(["A", "u", "f", " ", "W"], "Auf W"));
});

test("level 1 distractor: same part of speech, another gloss and spelling, close in rank", () => {
  const words = [
    W("Tag", { ru: "день" }),
    W("Nacht", { ru: "ночь" }),
    W("gehen", { pos: "verb", ru: "идти" }),
    W("Tag2", { id: "x", w: "Tag", ru: "другой" }),
    W("Woche", { ru: "неделя" }),
    W("Monat", { ru: "день" }),
  ];
  for (let i = 0; i < 30; i++) {
    const d = X.distractor(words, 0, E.seeded(i));
    assert.ok(["Nacht", "Woche"].includes(d!.w), d!.w);
  }
  assert.equal(X.distractor([W("a"), W("b", { pos: "verb" })], 0, E.seeded(1))!.w, "b", "any word if no same pos");
});

test("sentences: marks, gap sentences with one mark only, rotation, card sentence", () => {
  assert.deepEqual(X.parseSentence("Der [[Tag]] ist schön."), [
    { text: "Der " },
    { mark: "Tag" },
    { text: " ist schön." },
  ]);
  assert.equal(X.marksIn("Ich [[kaufe]] heute [[ein]]."), 2);
  const list = ["Ich [[kaufe]] heute [[ein]].", "Ich muss [[einkaufen]].", "Kein Mark.", "Ich habe [[eingekauft]]."];
  assert.equal(X.pickGapSentence(["Ich [[kaufe]] [[ein]].", "Ohne."], -1, E.seeded(1)), -1);
  const rng = E.seeded(3);
  let last = -1;
  for (let i = 0; i < 30; i++) {
    const k = X.pickGapSentence(list, last, rng);
    assert.ok([1, 3].includes(k));
    assert.notEqual(k, last, "not the same sentence twice in a row");
    last = k;
  }
  assert.equal(X.pickGapSentence(["Nur [[ein]] Satz."], 0, rng), 0, "the only one may repeat");
  assert.equal(X.cardSentence(["Ohne Markierung.", "Mit [[Tag]]."]), "Mit [[Tag]].");
  assert.equal(X.cardSentence(["Ohne Markierung."]), "Ohne Markierung.");
  assert.equal(X.plainSentence("Der [[Tag]] ist [[schön]]."), "Der Tag ist schön.");
});

test("display of nouns: article, plural, two articles; articles asked on levels 3, 4 and 5a only", () => {
  const tag = W("Tag", { a: ["der"], pl: "Tage" });
  assert.equal(X.withArticle(tag), "der Tag");
  assert.equal(X.pluralText(tag), "die Tage");
  assert.equal(X.withArticle(W("Angestellte", { a: ["der", "die"] })), "der/die Angestellte");
  assert.equal(X.withArticle(W("Schweiz")), "Schweiz");
  assert.equal(X.pluralText(W("heiße Schokolade", { pl: "heiße Schokoladen" })), "heiße Schokoladen");
  assert.equal(X.withArticle({ ...tag, pos: "verb" }), "Tag");
  assert.deepEqual(
    (["0", "1", "2", "3", "4", "5", "5a"] satisfies X.ExerciseId[]).map((l) => X.asksArticle(tag, l, true)),
    [false, false, false, true, true, false, true],
  );
  assert.equal(X.asksArticle(tag, "3", false), false, "setting off");
  assert.equal(X.asksArticle(W("Schweiz"), "3", true), false, "no article known");
  assert.ok(X.articleRight(W("Joghurt", { a: ["der", "das"] }), "das"));
});

test("article exercise (DESIGN 13): nouns with an article only; either of two articles is right", () => {
  const tisch = W("Tisch", { a: ["der"], pl: "Tische" });
  const mail = W("Mail", { a: ["die", "das"] });
  assert.ok(X.hasArticleExercise(tisch));
  assert.equal(X.hasArticleExercise(W("Schweiz")), false, "no article known");
  assert.equal(X.hasArticleExercise({ ...tisch, pos: "verb" }), false, "not a noun");
  assert.equal(X.hasArticleExercise({ ...tisch, a: undefined }), false, "no article field");
  assert.equal(X.hasArticleExercise(null), false);

  assert.deepEqual(X.buildArticleExercise(tisch), { noun: "Tisch", options: ["der", "die", "das"], right: ["der"] });
  assert.deepEqual(X.buildArticleExercise(mail)!.right, ["die", "das"], "right ones in button order");
  assert.equal(X.buildArticleExercise(W("Schweiz")), null);

  assert.deepEqual(X.judgeArticle(tisch, "der"), { ok: true, given: "der Tisch", right: "der Tisch" });
  assert.deepEqual(X.judgeArticle(tisch, "das"), { ok: false, given: "das Tisch", right: "der Tisch" });
  assert.deepEqual(
    ["der", "die", "das"].map((a) => X.judgeArticle(mail, a).ok),
    [false, true, true],
    "two articles: either is right",
  );
  assert.equal(X.judgeArticle(mail, "der").right, "die/das Mail", "the right answer shows both");
  assert.deepEqual(X.judgeArticle(tisch, null), { ok: false, given: null, right: "der Tisch" }, "don't know");
  // the article question of levels 3, 4 and 5a is not asked on the article exercise itself
  assert.equal(X.asksArticle(tisch, X.ART, true), false);
});
