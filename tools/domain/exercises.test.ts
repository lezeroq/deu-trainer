// Answer comparison and exercise building (src/domain/exercises.ts, DESIGN 7 and 13): judging, vowel blanks,
// letter tiles, distractors, sentences, articles.
// Usage: node --import ./tools/ts-register.mjs --test tools/domain/exercises.test.ts   (or `make test`)
process.env.TZ = "Europe/Berlin"; // as every domain test (the engine's and statistics' dates cross the time switches)

import assert from "node:assert/strict";
import fs from "node:fs";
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

test("dots inside a phrase are a space, however they are typed or left out (DESIGN 5)", () => {
  const vomBis = { w: "vom ... bis", pos: "other" }; // w0695
  for (const typed of ["vom ... bis", "vom bis", "vom...bis", "vom … bis", "vom…bis", "Vom .. bis", "vom ... bis ..."])
    assert.equal(X.judge(typed, { target: vomBis.w, word: vomBis }), "ok", typed);
  for (const typed of ["vom", "bis", "vombis", "vom ... zum", "vom.bis"])
    assert.equal(X.judge(typed, { target: vomBis.w, word: vomBis }), "wrong", typed);
  assert.equal(X.judge("…", { target: vomBis.w, word: vomBis }), "empty");
  assert.ok(X.same("Guten Tag …", "Guten Tag"), "at the end as before with three dots");
  assert.ok(!X.same("z. B.", "z B"), "one dot stays");
  // the tiles keep the dots in their places; the right letters are right, others are not
  const t = X.buildTiles(vomBis.w, E.seeded(1), false);
  assert.ok(X.tilesRight(t.chars, vomBis.w));
  assert.ok(!X.tilesRight([..."mov ... bis"], vomBis.w));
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

test("judgeTyped: a typed article is the pick; no article, empty: a note; a form or synonym: one more try", () => {
  const tag = { w: "Tag", pos: "noun" };
  const q = {
    target: "Tag",
    word: tag,
    forms: ["Tage", "Tagen"],
    others: [{ w: "Datum" }],
    askArticle: true,
    article: null,
    retried: false,
  };
  const answer = (ok: boolean, word: string) => ({ kind: "answer", ok, word });
  assert.deepEqual(X.judgeTyped("der Tag ", q), { article: "der", result: answer(true, "Tag") });
  assert.deepEqual(X.judgeTyped("Tag", q), { article: null, result: { kind: "note", why: "pickArticle" } });
  assert.deepEqual(X.judgeTyped("Tag", { ...q, article: "die" }), { article: null, result: answer(true, "Tag") });
  assert.deepEqual(X.judgeTyped("  ", { ...q, article: "der" }).result, { kind: "note", why: "empty" });
  assert.deepEqual(X.judgeTyped("die", { ...q, article: "der" }).result, answer(false, "die"), "an article alone");
  assert.deepEqual(X.judgeTyped("das Tage", q).result, { kind: "retry", why: "form" });
  assert.deepEqual(X.judgeTyped("das Datum", q).result, { kind: "retry", why: "synonym" });
  assert.deepEqual(X.judgeTyped("das Tage", { ...q, retried: true }).result, answer(false, "Tage"));
  // without the article asked, the text is judged whole
  const noArt = { ...q, askArticle: false };
  assert.deepEqual(X.judgeTyped("Tag", noArt), { article: null, result: answer(true, "Tag") });
  assert.deepEqual(X.judgeTyped("  ", noArt).result, { kind: "note", why: "empty" });
});

test("judgeTyped: another word that fits the gap gets one more try, once, only for a wrong answer", () => {
  const q = { target: "Tag", word: { w: "Tag", pos: "noun" }, forms: [], others: [], askArticle: false };
  const fits = (typed: string) => typed.trim() === "Abend";
  const free = { ...q, article: null, retried: false, fitsOther: fits };
  assert.deepEqual(X.judgeTyped("Abend", free).result, { kind: "retry", why: "otherWord" });
  assert.deepEqual(X.judgeTyped("Abend", { ...free, retried: true }).result, {
    kind: "answer",
    ok: false,
    word: "Abend",
  });
  assert.deepEqual(X.judgeTyped("Morgen", free).result, { kind: "answer", ok: false, word: "Morgen" });
  assert.deepEqual(X.judgeTyped("Abend", { ...free, fitsOther: null }).result, {
    kind: "answer",
    ok: false,
    word: "Abend",
  });
  // an article in front is left out: only the word itself can be another word of the sets (DESIGN 5, level 5)
  const sets = { ...free, fitsOther: (typed: string) => ["die", "Abend"].includes(typed.trim().split(" ")[0]!) };
  const wrong = { kind: "answer", ok: false };
  assert.deepEqual(X.judgeTyped("die Quatsch", sets).result, { ...wrong, word: "die Quatsch" });
  assert.deepEqual(X.judgeTyped("den Quatsch", sets).result, { ...wrong, word: "den Quatsch" });
  assert.deepEqual(X.judgeTyped("die Abend", sets).result, { kind: "retry", why: "otherWord" });
  assert.deepEqual(X.judgeTyped("die", sets).result, { kind: "retry", why: "otherWord" }, "the article is the word");
});

test("answerWithArticle: a wrong article is wrong unless forgiven; the given answer has the picked article", () => {
  const tag = { a: ["der"] };
  const q = { wordOk: true, given: "Tag", askArticle: true, article: "der" as const, forgive: false };
  assert.deepEqual(X.answerWithArticle(tag, q), { ok: true, given: "der Tag", forgiven: false });
  assert.deepEqual(X.answerWithArticle(tag, { ...q, article: "die" }), {
    ok: false,
    given: "die Tag",
    forgiven: false,
  });
  assert.deepEqual(X.answerWithArticle(tag, { ...q, article: "die", forgive: true }), {
    ok: true,
    given: "die Tag",
    forgiven: true,
  });
  assert.deepEqual(X.answerWithArticle(tag, { ...q, wordOk: false, article: "die", forgive: true }), {
    ok: false,
    given: "die Tag",
    forgiven: false,
  });
  assert.deepEqual(X.answerWithArticle(tag, { ...q, askArticle: false, article: null }), {
    ok: true,
    given: "Tag",
    forgiven: false,
  });
});

test("emptyGap: Enter moves on to a later empty gap while another is filled; any other empty gap gets a note", () => {
  assert.equal(X.emptyGap(["ruft", "an"], 0), null);
  assert.deepEqual(X.emptyGap(["ruft", ""], 0), { at: 1, note: false });
  assert.deepEqual(X.emptyGap(["ruft", ""], -1), { at: 1, note: true }, "no gap had the focus");
  assert.deepEqual(X.emptyGap(["", "an"], 1), { at: 0, note: true }, "an empty gap before the focus");
  assert.deepEqual(X.emptyGap([" ", ""], 0), { at: 0, note: true }, "nothing filled");
  assert.deepEqual(X.emptyGap([""], 0), { at: 0, note: true });
});

test("splitArticle: der, die or das typed in front is the pick, another article is only taken off (DESIGN 21)", () => {
  assert.deepEqual(X.splitArticle("die Wohnung", "Wohnung"), { article: "die", rest: "Wohnung" });
  assert.deepEqual(X.splitArticle("  Das  Haus ", "Haus"), { article: "das", rest: "Haus " });
  assert.deepEqual(X.splitArticle("den Tisch", "Tisch"), { article: null, rest: "Tisch" });
  assert.deepEqual(X.splitArticle("Wohnung", "Wohnung"), { article: null, rest: "Wohnung" });
  assert.deepEqual(X.splitArticle("die ", "Wohnung"), { article: null, rest: "die " }, "an article alone");
  assert.deepEqual(X.splitArticle("die Hard", "Die Hard"), { article: null, rest: "die Hard" }, "the word's own");
  assert.deepEqual(X.splitArticle("Dieb", "Dieb"), { article: null, rest: "Dieb" });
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

test("letter tiles placed: each slot's letter, fixed characters as they are; the marks by character once answered", () => {
  const t = { chars: [..."Ab-c"], slots: [null, null, "-", null], tiles: [..."cbA"].map((ch, id) => ({ id, ch })) };
  assert.deepEqual(X.placedLetters(t, [2, 1, null, null]), ["A", "b", "-", null]);
  assert.deepEqual(X.tileMarks(t, [2, 1, null, null]), [true, true, null, false], "an empty slot is wrong");
  assert.deepEqual(X.tileMarks(t, [1, 2, null, 0]), [false, false, null, true]);
  assert.deepEqual(X.tileMarks({ ...t, tiles: [..."cBa"].map((ch, id) => ({ id, ch })) }, [2, 1, null, 0]), [
    true,
    true,
    null,
    true,
  ]);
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

test("display of nouns: article, plural, two articles; articles asked on levels 3, 4 and 5a only, always (DESIGN 20)", () => {
  const tag = W("Tag", { a: ["der"], pl: "Tage" });
  assert.equal(X.withArticle(tag), "der Tag");
  assert.equal(X.pluralText(tag), "die Tage");
  assert.equal(X.withArticle(W("Angestellte", { a: ["der", "die"] })), "der/die Angestellte");
  assert.equal(X.withArticle(W("Schweiz")), "Schweiz");
  assert.equal(X.pluralText(W("heiße Schokolade", { pl: "heiße Schokoladen" })), "heiße Schokoladen");
  assert.equal(X.withArticle({ ...tag, pos: "verb" }), "Tag");
  assert.deepEqual(
    (["0", "1", "2", "3", "4", "5", "5a"] satisfies X.ExerciseId[]).map((l) => X.asksArticle(tag, l)),
    [false, false, false, true, true, false, true],
  );
  assert.equal(X.asksArticle(W("Schweiz"), "3"), false, "no article known");
  assert.equal(X.asksArticle({ ...tag, pos: "verb" }, "3"), false, "not a noun");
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
  assert.equal(X.asksArticle(tisch, X.ART), false);
});

/* ---------------- sentence cards (DESIGN 15) ---------------- */

test("isSentence: pos 'sentence' only", () => {
  assert.ok(X.isSentence({ pos: "sentence" }));
  assert.ok(!X.isSentence({ pos: "noun" }));
  assert.ok(!X.isSentence({ pos: null }));
  assert.ok(!X.isSentence({}));
});

test("checkSentence: case, umlauts as ae/oe/ue/ss and punctuation do not matter", () => {
  const ok = (typed: string, right: string) => X.checkSentence(typed, right);
  assert.deepEqual(ok("Ich habe es eilig.", "Ich habe es eilig."), { ok: true, typos: [] }, "exact");
  assert.deepEqual(ok("ich habe es eilig", "Ich habe es eilig."), { ok: true, typos: [] }, "case, no full stop");
  assert.deepEqual(ok("kommst du mit", "Kommst Du mit?"), { ok: true, typos: [] }, "a capital inside");
  assert.deepEqual(ok("Ich moechte in meiner Wohnung uebernachten", "Ich möchte in meiner Wohnung übernachten."), {
    ok: true,
    typos: [],
  });
  assert.deepEqual(ok("Strasse", "Straße"), { ok: true, typos: [] }, "ß as ss");
  assert.deepEqual(ok("  Ruf   mich, bitte – an ! ", "Ruf mich bitte an!"), { ok: true, typos: [] }, "spaces, a dash");
  assert.deepEqual(ok("„Hallo“, sagt er.", '"Hallo", sagt er'), { ok: true, typos: [] }, "quotes");
  assert.deepEqual(ok("Wie geht’s?", "Wie geht's?"), { ok: true, typos: [] }, "a typographic apostrophe");
});

test("checkSentence: punctuation between two words parts them, a hyphen inside a word does not", () => {
  const ok = (typed: string, right: string) => X.checkSentence(typed, right);
  assert.deepEqual(ok("Bis dahin,herzliche Grüße", "Bis dahin, herzliche Grüße."), { ok: true, typos: [] }, "a,b");
  assert.deepEqual(ok("Ja.Nein!Gut", "Ja. Nein! Gut."), { ok: true, typos: [] }, "a.b");
  assert.deepEqual(ok("Ich lese meine E-Mail.", "Ich lese meine Email."), { ok: true, typos: [] }, "E-Mail");
  assert.deepEqual(ok("Ich lese meine Email", "Ich lese meine E–Mail."), { ok: true, typos: [] }, "a dash");
  assert.deepEqual(ok("Die Woh\u00adnung", "Die Wohnung"), { ok: true, typos: [] }, "a soft hyphen");
  assert.deepEqual(ok("Er sagt ‚ja‘", "Er sagt: „Ja“."), { ok: true, typos: [] }, "German single quotes");
  assert.deepEqual(ok("Wie geht‚s", "Wie geht's?"), { ok: true, typos: [] }, "‚ as an apostrophe, as norm() reads it");
  assert.equal(ok("Bis dahinherzliche Grüße", "Bis dahin, herzliche Grüße.").ok, false, "no space, no comma");
});

test("checkSentence: none in a word of up to 3 letters, one up to 5, two in a longer one; a swap of neighbours is one", () => {
  const typos = (typed: string, right: string) => X.checkSentence(typed, right);
  // up to 3 letters: exact (owner); 4–5 letters: 1; longer: 2
  assert.equal(typos("Kannst Du dir bitte helfen", "Kannst Du mir bitte helfen?").ok, false, "dir for mir");
  assert.equal(typos("Er geht", "Es geht").ok, false, "Er for Es");
  assert.equal(typos("Wir treffen uns an Samstag", "Wir treffen uns am Samstag.").ok, false, "an for am");
  assert.equal(typos("Ihc habe es eilig", "Ich habe es eilig.").ok, false, "a swap in 3 letters");
  assert.equal(typos("Ich habe es eilig", "Ich habe es eilig.").ok, true, "3 letters exact");
  assert.deepEqual(typos("Ich hbe es eilig.", "Ich habe es eilig."), { ok: true, typos: [1] }, "1 in 4 letters");
  assert.equal(typos("Ich hxbx es eilig", "Ich habe es eilig.").ok, false, "2 in 4 letters");
  assert.deepEqual(typos("Ich habe es eilig", "Ich habe es elig."), { ok: true, typos: [3] }, "an extra letter");
  assert.deepEqual(typos("Ich habe es eiilg", "Ich habe es eilig."), { ok: true, typos: [3] }, "a swap (5 letters)");
  assert.equal(typos("Ich habe es xilxg", "Ich habe es eilig.").ok, false, "2 in 5 letters");
  assert.deepEqual(typos("Wohnnug", "Wohnung").typos, [0], "a swap is one");
  assert.deepEqual(typos("Whonnug", "Wohnung"), { ok: true, typos: [0] }, "2 in 7 letters");
  assert.equal(typos("Whonnugg", "Wohnung").ok, false, "3 in 7 letters");
  assert.deepEqual(typos("bitee", "bitten"), { ok: true, typos: [0] }, "2 in 6 letters");
  assert.equal(typos("bxtxxn", "bitten").ok, false, "3 in 6 letters");
  assert.equal(typos("bxtxx", "bitten").ok, false, "4 in 6 letters");
  assert.deepEqual(typos("schon", "schön"), { ok: true, typos: [0] }, "schön is 6 letters as schoen: 1 is fine");
  // letters only: geht's has 5 letters (the apostrophe does not count), so 1 typo is the limit
  assert.deepEqual(typos("geht'x", "geht's"), { ok: true, typos: [0] }, "1 in geht's");
  assert.equal(typos("gxht'x", "geht's").ok, false, "2 in geht's (5 letters)");
  assert.deepEqual(typos("Ich mochte in meiner Wonung ubernachten", "Ich möchte in meiner Wohnung übernachten."), {
    ok: true,
    typos: [1, 4, 5],
  });
});

test("checkSentence: a missing, an extra or a swapped word is wrong", () => {
  assert.deepEqual(X.checkSentence("Ich habe eilig", "Ich habe es eilig."), { ok: false, typos: [] }, "missing");
  assert.deepEqual(X.checkSentence("Ich habe es so eilig", "Ich habe es eilig."), { ok: false, typos: [] }, "extra");
  assert.equal(X.checkSentence("Ich es habe eilig", "Ich habe es eilig.").ok, false, "swapped words");
  assert.equal(X.checkSentence("", "Ich habe es eilig.").ok, false, "empty");
  assert.equal(X.checkSentence("Hund", "Katze").ok, false, "one word, wrong");
  assert.deepEqual(X.checkSentence("eilig", "eilig"), { ok: true, typos: [] }, "one word (a level 3 blank)");
  assert.deepEqual(X.checkSentence("Dich", "dich"), { ok: true, typos: [] });
});

test("sentence words and end: tiles without the punctuation at their ends, the final punctuation apart", () => {
  assert.deepEqual(X.sentenceWords("Kommst Du mit?"), ["Kommst", "Du", "mit"]);
  assert.deepEqual(X.sentenceWords("Ruf mich bitte an!"), ["Ruf", "mich", "bitte", "an"]);
  assert.deepEqual(X.sentenceWords("Ja, ich komme – gern."), ["Ja", "ich", "komme", "gern"]);
  assert.deepEqual(X.sentenceWords("Wie geht's?"), ["Wie", "geht's"]);
  assert.equal(X.sentenceEnd("Kommst Du mit?"), "?");
  assert.equal(X.sentenceEnd("Ich habe es eilig."), ".");
  assert.equal(X.sentenceEnd("Wirklich?!"), "?!");
  assert.equal(X.sentenceEnd("Ruf mich bitte an !"), "!");
  assert.equal(X.sentenceEnd("ohne Punkt"), "");
  // only . ! ? … end a sentence: a closing quote or bracket before them stays with the last word
  assert.equal(X.sentenceEnd("Er sagt: „Ja“."), ".");
  assert.equal(X.sentenceEnd("Gut (ja)."), ".");
  assert.equal(X.sentenceEnd("Na ja…"), "…");
  assert.equal(X.sentenceEnd("Er sagt: „Ja!“"), "");
});

test("sentenceParts: each word with the punctuation around it, numbered as sentenceWords numbers them", () => {
  assert.deepEqual(X.sentenceParts("Ja, ich komme – gern."), [
    { pre: "", word: "Ja", post: ",", i: 0 },
    { pre: "", word: "ich", post: "", i: 1 },
    { pre: "", word: "komme", post: "", i: 2 },
    { pre: "–", word: "", post: "", i: -1 },
    { pre: "", word: "gern", post: ".", i: 3 },
  ]);
  assert.deepEqual(X.sentenceParts(" Er sagt: „Ja“. "), [
    { pre: "", word: "Er", post: "", i: 0 },
    { pre: "", word: "sagt", post: ":", i: 1 },
    { pre: "„", word: "Ja", post: "“.", i: 2 },
  ]);
  for (const s of ["Kommst Du mit?", "Wie geht's?", "Ruf mich bitte an!", "(Na) gut…"])
    assert.deepEqual(
      X.sentenceParts(s)
        .filter((p) => p.i >= 0)
        .map((p) => p.word),
      X.sentenceWords(s),
      s,
    );
});

test("buildSentenceChoice: the right translation and up to two others, all different", () => {
  const rng = E.seeded(4);
  const word = { ru: "Я спешу." };
  const none = X.buildSentenceChoice(word, [], rng);
  assert.deepEqual(none, { options: ["Я спешу."], right: 0 });
  for (let i = 0; i < 30; i++) {
    const one = X.buildSentenceChoice(word, [{ ru: "Позвони мне!" }, { ru: "Я спешу." }], rng);
    assert.equal(one.options.length, 2, "one other sentence: two options");
    assert.equal(one.options[one.right], "Я спешу.");
    const others = ["Позвони мне!", "Ты пойдёшь с нами?", "Я спешу.", "Позвони мне!", "Мне холодно.", "Удачи!"];
    const five = X.buildSentenceChoice(
      word,
      others.map((ru) => ({ ru })),
      rng,
    );
    assert.equal(five.options.length, 3);
    assert.equal(new Set(five.options).size, 3, "no two equal options");
    assert.equal(five.options[five.right], "Я спешу.");
  }
  const rights = new Set(
    Array.from({ length: 40 }, () => X.buildSentenceChoice(word, [{ ru: "a" }, { ru: "b" }], rng).right),
  );
  assert.deepEqual([...rights].sort(), [0, 1, 2], "the right one anywhere");
});

test("buildSentenceChoice: fewer than two different others are filled up from `fill`, never with an equal one", () => {
  const rng = E.seeded(5);
  const word = { ru: "Я спешу." };
  const fill = ["Я спешу", "Позвони мне!", "дом", "дом", "кот"].map((ru) => ({ ru }));
  for (let i = 0; i < 30; i++) {
    // one other card: it stays, one word is added
    const one = X.buildSentenceChoice(word, [{ ru: "Позвони мне!" }], rng, fill);
    assert.equal(one.options.length, 3);
    assert.equal(new Set(one.options.map((o) => X.norm(o))).size, 3, one.options.join(" | "));
    assert.ok(one.options.includes("Позвони мне!"), "the other card is kept");
    assert.ok(
      one.options.some((o) => o === "дом" || o === "кот"),
      "a word fills up",
    );
    // the only other card has the same translation: two words
    const same = X.buildSentenceChoice(word, [{ ru: "Я спешу." }], rng, fill);
    assert.equal(same.options.length, 3);
    assert.equal(new Set(same.options.map((o) => X.norm(o))).size, 3, same.options.join(" | "));
    assert.equal(same.options[same.right], "Я спешу.");
    // two different others: `fill` is not used
    const two = X.buildSentenceChoice(word, [{ ru: "a" }, { ru: "b" }], rng, fill);
    assert.deepEqual(two.options.filter((o) => o !== "Я спешу.").sort(), ["a", "b"]);
  }
  // with only one word to fill from: two options
  assert.equal(X.buildSentenceChoice(word, [], rng, [{ ru: "дом" }]).options.length, 2);
});

test("buildOrder: the tiles never start in order; orderRight takes equal words in either place", () => {
  const rng = E.seeded(8);
  for (const w of ["Kommst Du mit?", "Ich habe es eilig.", "Ja ja.", "Nein, nein, nein!", "Bis morgen!"]) {
    const words = X.sentenceWords(w);
    for (let i = 0; i < 50; i++) {
      const { tiles } = X.buildOrder(w, rng);
      assert.deepEqual([...tiles].sort(), [...words].sort(), w);
      if (new Set(words.map((x) => X.fold(x))).size >= 2)
        assert.ok(!X.orderRight(tiles, w), `${w}: ${tiles.join(" ")}`);
    }
  }
  assert.ok(X.orderRight(["Kommst", "Du", "mit"], "Kommst Du mit?"));
  assert.ok(X.orderRight(["kommst", "du", "mit"], "Kommst Du mit?"), "compared as same()");
  assert.ok(!X.orderRight(["Du", "Kommst", "mit"], "Kommst Du mit?"));
  assert.ok(!X.orderRight(["Kommst", "Du"], "Kommst Du mit?"), "not all placed");
  // a repeated word: either tile in either place
  const w = "Du bist du.";
  const tiles = ["Du", "bist", "du"];
  assert.ok(X.orderRight(tiles, w));
  assert.ok(X.orderRight(["du", "bist", "Du"], w));
  const twice = "Ich sage es dir und ich sage es gern.";
  assert.ok(X.orderRight(["Ich", "sage", "es", "dir", "und", "ich", "sage", "es", "gern"], twice));
  assert.ok(!X.orderRight(["Ich", "sage", "dir", "es", "und", "ich", "sage", "es", "gern"], twice));
});

test("orderMarks: each filled slot against the sentence's word there, equal words in either place; empty null", () => {
  assert.deepEqual(X.orderMarks(["Ich", "gehe", null], "Ich gehe heim."), [true, true, null]);
  assert.deepEqual(X.orderMarks(["gehe", "Ich", "heim"], "Ich gehe heim."), [false, false, true]);
  assert.deepEqual(X.orderMarks(["die", "Katze", "und", "die", "Maus"], "Die Katze und die Maus."), [
    true,
    true,
    true,
    true,
    true,
  ]);
});

test("checkBlanks: each typed word against its blank's word; typos and the sentence as given", () => {
  const w = "Wir fahren morgen nach Berlin.";
  assert.deepEqual(X.checkBlanks(w, [1, 4], ["fahren", " Berlin "]), {
    ok: true,
    typos: [],
    given: "Wir fahren morgen nach Berlin.",
  });
  assert.deepEqual(X.checkBlanks(w, [1, 4], ["fahrne", "Berlin"]), {
    ok: true,
    typos: [1],
    given: "Wir fahrne morgen nach Berlin.",
  });
  assert.deepEqual(X.checkBlanks(w, [1, 4], ["gehen", "Bern"]).ok, false);
  assert.equal(X.checkBlanks("„Ja“, sagt er.", [0], ["ja"]).given, "„ja“, sagt er.", "the punctuation stays around");
});

test("pickBlanks: 1 blank up to 4 words, else 2; words of 3 letters or more; other words next time", () => {
  const rng = E.seeded(5);
  const words = (w: string) => X.sentenceWords(w);
  for (let i = 0; i < 50; i++) {
    const a = X.pickBlanks("Ich habe es eilig.", rng);
    assert.equal(a.length, 1);
    assert.ok(words("Ich habe es eilig.")[a[0]!]!.length >= 3);
    const b = X.pickBlanks("Ich möchte in meiner Wohnung übernachten.", rng);
    assert.equal(b.length, 2);
    assert.deepEqual(
      b,
      [...b].sort((x, y) => x - y),
    );
    assert.notEqual(b[0], b[1]);
    assert.ok(b.every((k) => words("Ich möchte in meiner Wohnung übernachten.")[k]!.length >= 3));
    const c = X.pickBlanks("Ja, du da, es ist so.", rng);
    assert.equal(c.length, 2, "5+ words: 2 blanks, also when only one word has 3 letters");
    assert.ok(c.includes(4), "ist, the one word of 3 letters");
    assert.deepEqual(X.pickBlanks("Du da!", rng).length, 1, "no word of 3 letters: any word");
    // the next time: other words where possible
    const d = X.pickBlanks("Ich habe es eilig.", rng, [1]);
    assert.ok([0, 3].includes(d[0]!), `${d.join()}`);
    const only = X.pickBlanks("Ja, du da!", rng, [2]);
    assert.deepEqual(only.length, 1);
    assert.notEqual(only[0], 2, "any word, and another one");
    assert.deepEqual(X.pickBlanks("Danke!", rng, [0]), [0], "one word: it again");
  }
});

test("hintOf: the first letter of each word, a _ for each further letter, punctuation kept", () => {
  assert.equal(X.hintOf("Ich habe es eilig."), "I__ h___ e_ e____.");
  assert.equal(X.hintOf("Kommst Du mit?"), "K_____ D_ m__?");
  assert.equal(X.hintOf("Ja, ich komme – gern!"), "J_, i__ k____ – g___!");
  assert.equal(X.hintOf("Ich möchte übernachten."), "I__ m_____ ü__________.");
});

test("one shuffle, one seeded generator and one ARTICLES in src/: the domain's, which the app imports", () => {
  const code: Record<string, string> = {};
  const walk = (dir: URL, name: string): void => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }))
      if (e.isDirectory()) walk(new URL(e.name + "/", dir), name + e.name + "/");
      else if (/\.(ts|svelte)$/.test(e.name)) code[name + e.name] = fs.readFileSync(new URL(e.name, dir), "utf8");
  };
  walk(new URL("../../src/", import.meta.url), "src/");
  const defined = (re: RegExp) => Object.keys(code).filter((f) => re.test(code[f]!));
  assert.deepEqual(defined(/function shuffle\b/), ["src/domain/exercises.ts"]);
  assert.deepEqual(defined(/function seeded\b/), ["src/domain/engine.ts"]);
  assert.deepEqual(defined(/\bARTICLES\s*[:=]/), ["src/domain/exercises.ts"]);
  // the same draws as before: a seeded shuffle the tests and the simulator rely on
  assert.deepEqual(X.shuffle([1, 2, 3, 4, 5, 6, 7, 8], E.seeded(7)), [5, 7, 2, 3, 4, 6, 8, 1]);
});
