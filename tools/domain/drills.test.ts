// Drills, practice by topic (src/domain/drills.ts, DESIGN 12): the topics, their items, the choice of the next
// item and the records, which never touch the learning state.
// Usage: node --import ./tools/ts-register.mjs --test tools/domain/drills.test.ts   (or `make test`)
process.env.TZ = "Europe/Berlin"; // as every domain test (the engine's and statistics' dates cross the time switches)

import assert from "node:assert/strict";
import test from "node:test";
import * as D from "../../src/domain/drills.ts";
import * as E from "../../src/domain/engine.ts";
import * as X from "../../src/domain/exercises.ts";
import type { Article, DrillRecord, Drills, Lang, Word, WordState } from "../../src/domain/types.ts";
import { drillKey, hasKey, LANGS, STR } from "../../src/i18n/i18n.ts";
import type { Key } from "../../src/i18n/i18n.ts";
import { formsSet, TODAY, word } from "../test-helpers.ts";

/* ---------------- drills: practice by topic (DESIGN 12) ---------------- */

// The verbs of tools/fixtures/forms-set.json as the app builds its words, and a learned state for some of them.
const drillWords = () =>
  formsSet().words.map((x) => ({ id: `verben-test:${x.id}`, w: x.w, a: x.a ?? [], conj: x.conj ?? null }));
const learnedAs = (iv: number, extra: Partial<WordState> = {}) =>
  word(E.REVIEW, { intervalDays: iv, answers: 6, ...extra });
const formsTopic = () => D.topicById("forms")!;
const deepFreeze = <T>(o: T): T => {
  if (o && typeof o === "object") for (const v of Object.values(Object.freeze(o))) deepFreeze(v);
  return o;
};
// A noun of the articles test: id in the set "kurs", the word, its articles.
type NounOf = (id: string, w: string, a: Article[], extra?: object) => D.DrillWord & { pos: string };

test("drills: every topic of the registry has an id, items, an exercise and a name in every language", () => {
  const seen = new Set<string>();
  for (const tp of D.TOPICS) {
    assert.match(tp.id, /^[a-z0-9-]+$/);
    assert.ok(!seen.has(tp.id), `${tp.id} once`);
    seen.add(tp.id);
    assert.equal(typeof tp.items, "function");
    assert.equal(typeof tp.exercise, "function");
    for (const lang of Object.keys(LANGS) as Lang[])
      assert.equal(typeof STR[lang][drillKey(tp.id) as Key], "string", `${lang} ${tp.id}`);
    assert.ok(hasKey(drillKey(tp.id)));
    assert.equal(D.topicById(tp.id), tp);
  }
  assert.deepEqual(
    D.TOPICS.map((tp) => tp.id),
    ["articles", "forms"],
    "articles first, as in the table of DESIGN 12.1",
  );
  assert.equal(D.topicById("nope"), null);
});

test("drills, articles: a learned noun with an article, either of two; others left out; the article exercise", () => {
  const noun: NounOf = (id, w, a, extra = {}) => ({ id: `kurs:${id}`, w, a, pos: "noun", conj: null, ...extra });
  const words = [
    noun("tisch", "Tisch", ["der"]),
    noun("joghurt", "Joghurt", ["der", "das"]), // two articles: one item, either is right
    noun("eltern", "Eltern", []), // a noun without an article (a plural only)
    noun("see", "See", ["der"]), // not learned
    noun("haus", "Haus", ["das"]), // on its first way through the levels
    { id: "kurs:gut", w: "gut", a: [], pos: "adj", conj: null },
    ...drillWords(), // verbs
  ];
  const progress = {
    "kurs:tisch": learnedAs(1),
    "kurs:joghurt": learnedAs(3, { due: E.addDays(TODAY, 3) }), // resting: still learned
    "kurs:eltern": learnedAs(2),
    "kurs:haus": word(2),
    "kurs:gut": learnedAs(1),
    "verben-test:sein": learnedAs(1),
  };
  const topic = D.topicById("articles")!;
  const items = topic.items(words, progress);
  assert.deepEqual(items, [
    { key: "kurs:tisch", id: "kurs:tisch", weight: 1 },
    { key: "kurs:joghurt", id: "kurs:joghurt", weight: 1 },
  ]);
  assert.ok(
    items.every((it) =>
      X.hasArticleExercise(words.find((w) => w.id === it.id) as Pick<Word, "w" | "pos" | "a"> | undefined),
    ),
  );
  for (const it of items) assert.equal(topic.exercise(it), X.ART);
  assert.deepEqual(
    D.topicItems(words, progress).map((x) => [x.topic.id, x.items.length]),
    [
      ["articles", 2],
      ["forms", 5],
    ],
  );
});

test("drills, forms: every slot of a learned verb, regular ones too; an irregular slot weighs three times", () => {
  const words = drillWords();
  const progress = {
    "verben-test:sein": learnedAs(1),
    "verben-test:arbeiten": learnedAs(2, { due: E.addDays(TODAY, 2) }), // resting: still learned
    "verben-test:fahren": learnedAs(5),
    "verben-test:haben": word(3), // on its first way through the levels: not learned
    "verben-test:lesen": word(E.FORMS_REVIEW, { intervalDays: 0 }), // at its sentence, never learned
    // dropped out of its review stage (DESIGN 14.3): iv = 0, its memory kept; out until it is learned again
    "verben-test:nehmen": word(6, {
      intervalDays: 0,
      stability: 9.4,
      difficulty: 4.2,
      lastReviewDay: TODAY,
      answers: 20,
      wrongAnswers: 3,
    }),
  };
  const items = formsTopic().items(words, progress);
  assert.deepEqual(
    [...new Set(items.map((it) => it.id))],
    ["verben-test:sein", "verben-test:arbeiten", "verben-test:fahren"],
  );
  assert.equal(items.length, 15, "five slots each");
  const of = (id: string) =>
    Object.fromEntries(items.filter((it) => it.id === id).map((it) => [it.slot!, it.weight] as const));
  assert.deepEqual(of("verben-test:sein"), { ich: 3, du: 3, er: 3, wir: 3, ihr: 3 });
  assert.deepEqual(of("verben-test:arbeiten"), { ich: 1, du: 1, er: 1, wir: 1, ihr: 1 });
  assert.deepEqual(of("verben-test:fahren"), { ich: 1, du: 3, er: 3, wir: 1, ihr: 1 });
  for (const it of items) {
    assert.equal(it.key, `${it.id}|${it.slot}`);
    assert.equal(formsTopic().exercise(it), "ft", "forms typing of that person, as level 4a");
  }
  // only the words passed (the enabled ones); a word without conj is no verb of this topic
  const fewer = formsTopic().items(words.slice(1), progress);
  assert.ok(!fewer.some((it) => it.id === "verben-test:sein"));
  const noun = { id: "a1-core:w0007", w: "Tisch", a: ["der"], conj: null };
  assert.deepEqual(formsTopic().items([noun], { [noun.id]: learnedAs(3) }), []);
});

test("drills, forms: the Präteritum slots of a learned past card, its irregular ones three times (DESIGN 16.2)", () => {
  const card = (id: string, pret: Record<string, string>) => ({
    id: `kurs:${id}`,
    w: pret.er!,
    a: [],
    pos: "past",
    pret,
  });
  const words = [
    card("kommen-past", { ich: "kam", du: "kamst", er: "kam", wir: "kamen", ihr: "kamt" }),
    card("finden-past", { ich: "fand", du: "fandest", er: "fand", wir: "fanden", ihr: "fandet" }),
    card("sein-past", { ich: "war", du: "warst", er: "war", wir: "waren", ihr: "wart" }),
    // a stray conj on a past card is no present tense to drill
    { ...card("machen-past", { ich: "machte", er: "machte" }), conj: { ich: "mache", du: "machst" } },
  ];
  const progress = {
    "kurs:kommen-past": learnedAs(1),
    "kurs:finden-past": learnedAs(4),
    "kurs:sein-past": word(3), // on its first way through the levels: not learned
    "kurs:machen-past": learnedAs(1),
  };
  const items = formsTopic().items(words, progress);
  const of = (id: string) =>
    Object.fromEntries(items.filter((it) => it.id === id).map((it) => [it.slot!, it.weight] as const));
  assert.deepEqual(of("kurs:kommen-past"), { ich: 1, du: 1, er: 1, wir: 1, ihr: 1 });
  assert.deepEqual(of("kurs:finden-past"), { ich: 1, du: 3, er: 1, wir: 1, ihr: 1 }, "fandest for fandst");
  assert.deepEqual(of("kurs:machen-past"), { ich: 1, er: 1 }, "its Präteritum, not the stray conj");
  assert.ok(!items.some((it) => it.id === "kurs:sein-past"));
  for (const it of items) {
    assert.equal(it.key, `${it.id}|${it.slot}`, "the key of DESIGN 12.4: no new stored shape");
    assert.equal(formsTopic().exercise(it), "ft");
  }
});

test("drills: a topic opens with DRILL_MIN items; the screen counts words and items last answered wrong", () => {
  const items = formsTopic().items(drillWords(), { "verben-test:sein": learnedAs(1) });
  const recs: Record<string, DrillRecord> = {
    "verben-test:sein|du": { answers: 2, wrongAnswers: 1, lastDay: TODAY, lastWrong: 1 },
    "verben-test:sein|er": { answers: 1, wrongAnswers: 1, lastDay: TODAY, lastWrong: 0 },
  };
  assert.deepEqual(D.summary(items, recs), { items: 5, words: 1, missed: 1, open: true });
  assert.equal(D.DRILL_MIN, 5);
  assert.deepEqual(D.summary(items.slice(0, 4)), { items: 4, words: 1, missed: 0, open: false });
  assert.ok(
    D.topicItems(drillWords(), {}).every((x) => x.items.length === 0),
    "nothing learned: no items",
  );
});

test("drills rule 2: weight 1, ×4 after a wrong last answer, ×2 when never asked, ×3 for an irregular slot", () => {
  const it = { key: "k", id: "a", weight: 1 };
  const irr = { key: "i", id: "a", weight: 3 };
  assert.equal(D.weightOf(it, { answers: 3, wrongAnswers: 0, lastDay: TODAY, lastWrong: 0 }), 1);
  assert.equal(D.weightOf(it, { answers: 3, wrongAnswers: 1, lastDay: TODAY, lastWrong: 1 }), 4);
  assert.equal(D.weightOf(it, undefined), 2);
  assert.equal(D.weightOf(irr, { answers: 1, wrongAnswers: 0, lastDay: TODAY, lastWrong: 0 }), 3);
  assert.equal(D.weightOf(irr, { answers: 1, wrongAnswers: 1, lastDay: TODAY, lastWrong: 1 }), 12);
  assert.equal(D.weightOf(irr, undefined), 6);
  assert.equal(D.weightOf({ key: "k", id: "a" }, undefined), 2, "no weight of the topic: 1");
  // drawn by weight: over many first picks of a run the shares follow 1 : 3 : 4 : 2
  const items = [
    { key: "a", id: "a", weight: 1 },
    { key: "b", id: "b", weight: 3 },
    { key: "c", id: "c", weight: 1 },
    { key: "d", id: "d", weight: 1 },
  ];
  const recs: Record<string, DrillRecord> = {
    a: { answers: 2, wrongAnswers: 0, lastDay: TODAY, lastWrong: 0 },
    b: { answers: 2, wrongAnswers: 0, lastDay: TODAY, lastWrong: 0 },
    c: { answers: 2, wrongAnswers: 1, lastDay: TODAY, lastWrong: 1 },
  };
  const rng = E.seeded(5);
  const count: Record<string, number> = { a: 0, b: 0, c: 0, d: 0 };
  const N = 20000;
  for (let i = 0; i < N; i++) count[D.nextItem(items, recs, D.newRun(), rng)!.key]!++;
  for (const [k, w] of Object.entries({ a: 1, b: 3, c: 4, d: 2 }))
    assert.ok(Math.abs(count[k]! / N - w / 10) < 0.015, `${k}: ${count[k]! / N} near ${w / 10}`);
});

test("drills rule 3: never the item just shown, in forms not the same verb twice, unless nothing else is left", () => {
  const progress = {
    "verben-test:sein": learnedAs(1),
    "verben-test:fahren": learnedAs(1),
    "verben-test:lesen": learnedAs(1),
  };
  const items = formsTopic().items(drillWords(), progress);
  const rng = E.seeded(11);
  const run = D.newRun();
  let prev: D.DrillItem | null = null;
  for (let i = 0; i < 500; i++) {
    const it = D.nextItem(items, {}, run, rng)!;
    if (prev) assert.notEqual(it.id, prev.id, "another verb");
    D.noteAnswer(run, it, rng() < 0.7, rng);
    prev = it;
  }
  // one verb only: another slot of it; one item only: that item again
  const one = formsTopic().items(drillWords(), { "verben-test:sein": learnedAs(1) });
  const r1 = D.newRun();
  let p1: D.DrillItem | null = null;
  for (let i = 0; i < 200; i++) {
    const it = D.nextItem(one, {}, r1, rng)!;
    if (p1) assert.notEqual(it.key, p1.key, "another slot of the same verb");
    D.noteAnswer(r1, it, rng() < 0.7, rng);
    p1 = it;
  }
  const single = [one[0]!];
  const r2 = D.newRun();
  D.noteAnswer(r2, single[0]!, true, rng);
  assert.equal(D.nextItem(single, {}, r2, rng), single[0]);
  assert.equal(D.nextItem([], {}, D.newRun(), rng), null);
});

test("drills rule 1: an item answered wrong comes back after 3 to 6 other items, until it is answered right", () => {
  const items = Array.from({ length: 12 }, (_, i) => ({ key: `s:w${i}|du`, id: `s:w${i}`, weight: 1 }));
  const gaps = new Set<number>();
  for (let seed = 1; seed <= 40; seed++) {
    const rng = E.seeded(seed);
    const run = D.newRun();
    const first = D.nextItem(items, {}, run, rng)!;
    let misses = 3; // the item is answered wrong three times, then right
    D.noteAnswer(run, first, false, rng);
    let since = 0;
    for (let i = 0; i < 60 && misses > 0; i++) {
      const it = D.nextItem(items, {}, run, rng)!;
      if (it.key !== first.key) {
        D.noteAnswer(run, it, true, rng);
        since++;
        continue;
      }
      assert.ok(since >= 3 && since <= 6, `back after ${since} other items`);
      gaps.add(since);
      misses--;
      D.noteAnswer(run, it, misses === 0, rng);
      since = 0;
    }
    assert.equal(misses, 0, "it came back until it was answered right");
    assert.deepEqual(run.back, []);
  }
  assert.deepEqual([...gaps].sort(), [3, 4, 5, 6], "every gap from 3 to 6 occurs");
});

test("drills rule 1: two items answered wrong come back in turn, the earlier one first", () => {
  const items = Array.from({ length: 10 }, (_, i) => ({ key: `s:w${i}`, id: `s:w${i}`, weight: 1 }));
  const rng = E.seeded(3);
  const run: D.DrillRun = { pos: 5, last: { key: items[5]!.key, id: items[5]!.id }, back: [] };
  run.back = [
    { key: items[1]!.key, at: 4 },
    { key: items[0]!.key, at: 3 },
  ];
  assert.equal(D.nextItem(items, {}, run, rng), items[0]);
  D.noteAnswer(run, items[0]!, true, rng);
  assert.equal(D.nextItem(items, {}, run, rng), items[1]);
  // a due item of the verb just shown waits one turn (rule 3)
  const blocked = { pos: 5, last: { key: "s:w9|ich", id: items[0]!.id }, back: [{ key: items[0]!.key, at: 2 }] };
  assert.notEqual(D.nextItem(items, {}, blocked, rng), items[0]);
});

test("drills: an answer updates the item's record { answers, wrongAnswers, lastDay, lastWrong }", () => {
  const drills: Drills = {};
  assert.deepEqual(D.record(drills, "forms", "s:sein|du", false, TODAY), {
    answers: 1,
    wrongAnswers: 1,
    lastDay: TODAY,
    lastWrong: 1,
  });
  assert.deepEqual(D.record(drills, "forms", "s:sein|du", true, "2026-03-28"), {
    answers: 2,
    wrongAnswers: 1,
    lastDay: "2026-03-28",
    lastWrong: 0,
  });
  D.record(drills, "articles", "s:tisch", true, TODAY);
  assert.deepEqual(drills, {
    forms: { "s:sein|du": { answers: 2, wrongAnswers: 1, lastDay: "2026-03-28", lastWrong: 0 } },
    articles: { "s:tisch": { answers: 1, wrongAnswers: 0, lastDay: TODAY, lastWrong: 0 } },
  });
  assert.deepEqual(Object.keys(drills.forms["s:sein|du"]), ["answers", "wrongAnswers", "lastDay", "lastWrong"]);
});

test("drills leave the learning state as it is: items, choice and records never write to learn", () => {
  // learned words with the memory of the review schedule (DESIGN 14.9: a drill never touches st, df or lr)
  const progress = {
    "verben-test:sein": learnedAs(1, { stability: 2.3065, difficulty: 2.1181, lastReviewDay: TODAY }),
    "verben-test:fahren": learnedAs(19, {
      stability: 48.2,
      difficulty: 5.1,
      lastReviewDay: E.addDays(TODAY, -19),
      due: TODAY,
    }),
    "verben-test:haben": word(3),
  };
  const learn = deepFreeze({ tick: 40, last: "verben-test:haben", progress });
  const words = deepFreeze(drillWords());
  const before = JSON.stringify(learn);
  const drills: Drills = {};
  const rng = E.seeded(8);
  const run = D.newRun();
  const items = formsTopic().items(words, learn.progress); // a frozen state: any write would throw
  for (let i = 0; i < 200; i++) {
    const it = D.nextItem(items, drills.forms || {}, run, rng)!;
    const ok = rng() < 0.7;
    D.record(drills, "forms", it.key, ok, TODAY);
    D.noteAnswer(run, it, ok, rng);
  }
  assert.equal(JSON.stringify(learn), before);
  assert.deepEqual(
    [
      progress["verben-test:fahren"].stability,
      progress["verben-test:fahren"].difficulty,
      progress["verben-test:fahren"].lastReviewDay,
    ],
    [48.2, 5.1, E.addDays(TODAY, -19)],
  );
  assert.ok(Object.keys(drills.forms!).length > 0);
});
