// Unit tests for the app's pure logic: the learning engine (app/js/engine.js, DESIGN 6.2–6.4) rule by rule,
// exercise building and answer comparison (exercises.js), statistics (stats.js), the import check (store.js)
// and the interface strings (i18n.js). Usage: node --test tools/unit.test.mjs   (or `make test`)
process.env.TZ = "Europe/Berlin"; // the dates below cross the summer and winter time switches

import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import * as E from "../app/js/engine.js";
import * as X from "../app/js/exercises.js";
import * as ST from "../app/js/stats.js";
import { checkBackup, DEFAULT_SETTINGS } from "../app/js/store.js";
import { LANGS, STR, setLang, t, tn } from "../app/js/i18n.js";

const TODAY = "2026-03-27";
const ids = (n, from = 1) => Array.from({ length: n }, (_, i) => `w${String(i + from).padStart(4, "0")}`);
const ctx = (order, extra = {}) => ({ order, today: TODAY, rng: E.seeded(1), ...extra });
const word = (s, extra = {}) => ({ ...E.fresh(0), s, ...extra });
const between = (v, [lo, hi], base) => v >= base + lo && v <= base + hi;

/* ---------------- randomness and dates ---------------- */

test("seeded random numbers repeat for the same seed and stay in [0, 1)", () => {
  const a = E.seeded(42),
    b = E.seeded(42);
  const xs = Array.from({ length: 1000 }, () => a());
  assert.deepEqual(
    xs.slice(0, 5),
    Array.from({ length: 5 }, () => b()),
  );
  assert.ok(xs.every((x) => x >= 0 && x < 1));
  const r = E.seeded(3);
  const ints = Array.from({ length: 2000 }, () => E.randInt(r, 8, 14));
  assert.equal(Math.min(...ints), 8);
  assert.equal(Math.max(...ints), 14);
});

test("addDays and daysBetween cross months, years, leap days and the time switches", () => {
  assert.equal(E.addDays("2026-01-31", 1), "2026-02-01");
  assert.equal(E.addDays("2026-02-28", 1), "2026-03-01");
  assert.equal(E.addDays("2028-02-28", 1), "2028-02-29");
  assert.equal(E.addDays("2026-12-30", 5), "2027-01-04");
  assert.equal(E.addDays("2026-03-01", -1), "2026-02-28");
  assert.equal(E.addDays("2026-03-28", 2), "2026-03-30", "over the switch to summer time (29 March)");
  assert.equal(E.addDays("2026-10-24", 2), "2026-10-26", "over the switch to winter time (25 October)");
  assert.equal(E.daysBetween("2026-03-28", "2026-03-30"), 2);
  assert.equal(E.daysBetween("2026-12-31", "2027-01-05"), 5);
  assert.equal(E.daysBetween("2026-10-26", "2026-10-24"), -2);
});

test("dayKey is the local day: the day ends at local midnight, also on the 23 and 25 hour days", () => {
  assert.equal(E.dayKey(new Date(2026, 2, 29, 23, 59)), "2026-03-29");
  assert.equal(E.dayKey(new Date(2026, 2, 30, 0, 0)), "2026-03-30");
  assert.equal(E.dayKey(new Date(2026, 9, 25, 23, 30)), "2026-10-25");
  assert.equal(E.dayKey(new Date(Date.UTC(2026, 9, 25, 22, 30))), "2026-10-25", "23:30 in Berlin winter time");
  assert.equal(E.dayKey(new Date(Date.UTC(2026, 9, 25, 23, 30))), "2026-10-26");
});

/* ---------------- 6.2 answering ---------------- */

test("correct at steps 0–4: one step up, f reset, back after 8–14 exercises", () => {
  for (let s = 0; s < 4; s++) {
    const st = { tick: 100, last: null, progress: { a: word(s, { f: 1 }) } };
    const res = E.answer(st, "a", String(s), true, ctx(["a"]));
    const e = st.progress.a;
    assert.equal(e.s, s + 1);
    assert.equal(e.f, 0);
    assert.equal(st.tick, 101);
    assert.ok(between(e.at, E.GAP_OK, st.tick), `at ${e.at}`);
    assert.equal(res.entered, false);
    assert.equal(st.last, "a");
  }
});

test("correct at step 4 enters the review stage with p = 0 and clean = true", () => {
  const st = { tick: 5, last: null, progress: { a: word(4, { p: 3, clean: false }) } };
  const res = E.answer(st, "a", "4", true, ctx(["a"]));
  assert.deepEqual([st.progress.a.s, st.progress.a.p, st.progress.a.clean, res.entered], [5, 0, true, true]);
});

test("review stage: the first passed exercise sets its bit and schedules the other", () => {
  const st = { tick: 10, last: null, progress: { a: word(5) } };
  const res = E.answer(st, "a", "5", true, ctx(["a"]));
  const e = st.progress.a;
  assert.equal(e.p, E.BIT_GAP);
  assert.equal(res.completed, null);
  assert.ok(between(e.at, E.GAP_OK, st.tick));
  assert.equal(E.exerciseFor(e, E.seeded(1)), "5a");
});

test("review stage: both exercises passed completes it; a clean review adds a day, up to 5", () => {
  const cases = [
    [0, true, 1, "first"],
    [1, true, 2, "later"],
    [4, true, 5, "later"],
    [5, true, 5, "later"],
    [0, false, 1, "first"],
    [3, false, 3, "later"],
  ];
  for (const [iv, clean, want, kind] of cases) {
    const st = { tick: 0, last: null, progress: { a: word(5, { p: E.BIT_GAP, iv, clean }) } };
    const res = E.answer(st, "a", "5a", true, ctx(["a"]));
    const e = st.progress.a;
    assert.equal(e.iv, want, `iv ${iv} clean ${clean}`);
    assert.equal(e.due, E.addDays(TODAY, want));
    assert.deepEqual([e.p, e.clean, res.completed], [0, true, kind]);
    assert.ok(E.isResting(e, TODAY));
    assert.ok(!E.isResting(e, E.addDays(TODAY, want)), "awake on its day");
  }
});

test("wrong: f + 1, not clean, back after 20–30 exercises; the second wrong answer moves one level down", () => {
  const st = { tick: 50, last: null, progress: { a: word(3) } };
  let res = E.answer(st, "a", "3", false, ctx(["a"]));
  let e = st.progress.a;
  assert.deepEqual([e.s, e.f, e.clean, e.w, res.dropped], [3, 1, false, 1, false]);
  assert.ok(between(e.at, E.GAP_BAD, st.tick));
  res = E.answer(st, "a", "3", false, ctx(["a"]));
  e = st.progress.a;
  assert.deepEqual([e.s, e.f, res.dropped], [2, 0, true]);
  assert.deepEqual([e.n, e.w], [2, 2]);
});

test("wrong twice at step 0 stays at step 0", () => {
  const st = { tick: 0, last: null, progress: { a: word(0) } };
  E.answer(st, "a", "0", false, ctx(["a"]));
  E.answer(st, "a", "0", false, ctx(["a"]));
  assert.deepEqual([st.progress.a.s, st.progress.a.f], [0, 0]);
});

test("wrong twice in the review stage: back to step 4, passed bits and interval cleared", () => {
  const st = { tick: 0, last: null, progress: { a: word(5, { p: E.BIT_GAP, iv: 3 }) } };
  E.answer(st, "a", "5a", false, ctx(["a"]));
  assert.deepEqual([st.progress.a.s, st.progress.a.p, st.progress.a.iv], [5, E.BIT_GAP, 3], "one wrong keeps all");
  E.answer(st, "a", "5a", false, ctx(["a"]));
  assert.deepEqual([st.progress.a.s, st.progress.a.p, st.progress.a.iv, st.progress.a.f], [4, 0, 0, 0]);
});

test("a correct answer after a wrong one in the review stage completes it unclean: the interval is kept", () => {
  const st = { tick: 0, last: null, progress: { a: word(5, { iv: 2 }) } };
  E.answer(st, "a", "5", false, ctx(["a"]));
  E.answer(st, "a", "5", true, ctx(["a"]));
  E.answer(st, "a", "5a", true, ctx(["a"]));
  assert.equal(st.progress.a.iv, 2);
});

test("exerciseFor: steps 0–4 are their level; review: 5 then 5a on the first pass, random later", () => {
  for (let s = 0; s < 5; s++) assert.equal(E.exerciseFor(word(s), E.seeded(1)), String(s));
  assert.equal(E.exerciseFor(word(5), E.seeded(1)), "5");
  assert.equal(E.exerciseFor(word(5, { p: E.BIT_GAP }), E.seeded(1)), "5a");
  assert.equal(E.exerciseFor(word(5, { p: E.BIT_RECALL, iv: 2 }), E.seeded(1)), "5");
  const rng = E.seeded(9);
  const seen = new Set(Array.from({ length: 50 }, () => E.exerciseFor(word(5, { iv: 2 }), rng)));
  assert.deepEqual([...seen].sort(), ["5", "5a"]);
});

test("a resting word wakes on its day at step 5 with p = 0, at = 0, clean = true", () => {
  const st = {
    tick: 300,
    last: null,
    progress: {
      a: word(5, { iv: 2, due: TODAY, clean: false, at: 120 }),
      b: word(5, { iv: 2, due: E.addDays(TODAY, 1) }),
    },
  };
  assert.equal(E.wake(st, TODAY), 1);
  assert.deepEqual(
    [st.progress.a.s, st.progress.a.p, st.progress.a.at, st.progress.a.clean, st.progress.a.due],
    [5, 0, 0, true, null],
  );
  assert.equal(st.progress.b.due, E.addDays(TODAY, 1));
});

test("waking is gradual: at most REVIEW_ROOM review-stage words in the queue, earliest day first", () => {
  const order = ids(E.REVIEW_ROOM + 10);
  const st = { tick: 0, last: null, progress: {} };
  order.forEach((id, i) => (st.progress[id] = word(5, { iv: 2, due: E.addDays(TODAY, -(i % 3)) })));
  st.progress[order[0]] = word(5, { iv: 1 }); // already reviewing
  assert.equal(E.wake(st, TODAY, order), E.REVIEW_ROOM - 1);
  const woken = order.filter((id) => E.isActive(st.progress[id]));
  assert.equal(woken.length, E.REVIEW_ROOM);
  const waiting = order.filter((id) => E.isDue(st.progress[id], TODAY));
  assert.ok(
    waiting.every((id) => st.progress[id].due >= E.addDays(TODAY, -1)),
    "the oldest days woke first",
  );
  assert.equal(E.wake(st, TODAY, order), 0, "no room left");
  E.answer(st, woken[1], "5", true, ctx(order));
  E.answer(st, woken[1], "5a", true, ctx(order));
  assert.equal(E.wake(st, TODAY, order), 1, "a completed review makes room for the next one");
});

test("waking never fills the queue beyond MAX_ACTIVE", () => {
  const order = ids(E.MAX_ACTIVE + 5);
  const st = { tick: 0, last: null, progress: {} };
  order.slice(0, E.MAX_ACTIVE - 2).forEach((id) => (st.progress[id] = word(1)));
  order.slice(E.MAX_ACTIVE - 2).forEach((id) => (st.progress[id] = word(5, { iv: 1, due: TODAY })));
  assert.equal(E.wake(st, TODAY, order), 2);
});

/* ---------------- 6.3 choosing the next exercise ---------------- */

test("the first exercise introduces 10 new words in order, due one after another", () => {
  const order = ids(30);
  const st = E.newState();
  const pick = E.next(st, ctx(order));
  assert.deepEqual(pick.introduced, order.slice(0, 10));
  assert.equal(pick.id, order[0]);
  assert.equal(pick.ex, "0");
  assert.deepEqual(
    order.slice(0, 10).map((id) => st.progress[id].at),
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  );
  assert.equal(st.progress[order[10]], undefined);
});

test("a beginner sees ten cards, then ten more mixed with the first ten one level up", () => {
  const order = ids(100);
  const st = E.newState();
  const c = ctx(order);
  const seen = [];
  for (let i = 0; i < 30; i++) {
    const p = E.next(st, c);
    seen.push([p.id, p.ex]);
    E.answer(st, p.id, p.ex, true, c);
  }
  assert.deepEqual(
    seen.slice(0, 10),
    order.slice(0, 10).map((id) => [id, "0"]),
  );
  const cards = seen.filter(([, ex]) => ex === "0").map(([id]) => id);
  assert.deepEqual(cards, order.slice(0, cards.length), "new words arrive in order");
  assert.ok(cards.length >= 20, `second batch arrived (${cards.length} cards)`);
  assert.ok(seen.some(([id, ex]) => order.slice(0, 10).includes(id) && ex === "1"));
});

test("rule 1: new words come when fewer than LOW_WATER young words are active, not when there are enough", () => {
  const order = ids(40);
  const st = { tick: 100, last: null, progress: {} };
  for (const id of order.slice(0, 4)) st.progress[id] = word(1, { at: 500 });
  for (const id of order.slice(4, 10)) st.progress[id] = word(4, { at: 90 });
  const p = E.next(st, ctx(order));
  assert.equal(p.introduced.length, E.BATCH, "4 young words < 5");
  const st2 = { tick: 100, last: null, progress: {} };
  for (const id of order.slice(0, 5)) st2.progress[id] = word(2, { at: 90 });
  assert.equal(E.next(st2, ctx(order)).introduced.length, 0, "5 young words are enough");
});

test("rule 1 and 3: no new words while MAX_ACTIVE words are active", () => {
  const order = ids(E.MAX_ACTIVE + 20);
  const st = { tick: 10, last: null, progress: {} };
  for (const id of order.slice(0, E.MAX_ACTIVE)) st.progress[id] = word(4, { at: 500 });
  const p = E.next(st, ctx(order));
  assert.equal(p.introduced.length, 0);
  assert.ok(order.slice(0, E.MAX_ACTIVE).includes(p.id), "an active word is taken early");
});

test("rule 2: the eligible word with the smallest at, ties by order, never the word just shown", () => {
  const order = ids(8);
  const st = { tick: 100, last: "w0002", progress: {} };
  order.forEach((id) => (st.progress[id] = word(3, { at: 200 })));
  st.progress.w0005.at = 95;
  st.progress.w0003.at = 95;
  st.progress.w0002.at = 10; // just shown: skipped although its at is the smallest
  assert.equal(E.next(st, ctx(order)).id, "w0003");
});

test("rule 3: nothing eligible, room left: a new batch starts", () => {
  const order = ids(30);
  const st = { tick: 100, last: null, progress: {} };
  for (const id of order.slice(0, 10)) st.progress[id] = word(3, { at: 150 });
  const p = E.next(st, ctx(order));
  assert.deepEqual(p.introduced, order.slice(10, 20));
  assert.equal(p.id, order[10]);
});

test("rule 4: nothing eligible and no new words: the earliest word is taken early", () => {
  const order = ids(3);
  const st = { tick: 100, last: "w0001", progress: {} };
  st.progress.w0001 = word(3, { at: 101 });
  st.progress.w0002 = word(3, { at: 130 });
  st.progress.w0003 = word(3, { at: 120 });
  assert.equal(E.next(st, ctx(order)).id, "w0003", "the word just shown is skipped");
  const solo = { tick: 100, last: "w0001", progress: { w0001: word(3, { at: 101 }) } };
  assert.equal(E.next(solo, ctx(["w0001"])).id, "w0001", "unless it is the only one");
});

test("rule 2 with only the last word eligible prefers another active word over a repeat", () => {
  const order = ids(2);
  const st = { tick: 100, last: "w0001", progress: { w0001: word(3, { at: 90 }), w0002: word(3, { at: 140 }) } };
  assert.equal(E.next(st, ctx(order)).id, "w0002");
});

test("rule 5: no active words and nothing new: done for today", () => {
  const order = ids(3);
  const st = { tick: 0, last: null, progress: {} };
  for (const id of order) st.progress[id] = word(5, { iv: 1, due: E.addDays(TODAY, 1) });
  const p = E.next(st, ctx(order));
  assert.equal(p.done, true);
  assert.equal(E.next(st, ctx(order, { today: E.addDays(TODAY, 1) })).id, order[0], "the next day they are back");
});

test("words outside the enabled sets are neither shown nor introduced, and keep their progress", () => {
  const core = ids(3),
    extra = ids(3, 100);
  const st = { tick: 0, last: null, progress: {} };
  for (const id of core) st.progress[id] = word(5, { iv: 1, due: E.addDays(TODAY, 1) });
  st.progress[extra[0]] = word(2);
  assert.equal(E.next(st, ctx(core)).done, true);
  assert.deepEqual(st.progress[extra[0]], word(2));
  const p = E.next(st, ctx([...core, ...extra]));
  assert.equal(p.id, extra[0]);
});

test("woken reviews come before learning words (at = 0)", () => {
  const order = ids(12);
  const st = { tick: 500, last: null, progress: {} };
  for (const id of order.slice(0, 10)) st.progress[id] = word(2, { at: 480 });
  st.progress.w0012 = word(5, { iv: 2, due: TODAY });
  const p = E.next(st, ctx(order));
  assert.equal(p.id, "w0012");
});

/* ---------------- 6.4 RANDOM ---------------- */

test("RANDOM picks only learned words, avoids the last one, and offers 5 and 5a", () => {
  const order = ids(6);
  const st = { tick: 0, last: "w0001", progress: {} };
  st.progress.w0001 = word(5, { iv: 1, due: E.addDays(TODAY, 1) });
  st.progress.w0002 = word(5, { iv: 5, due: E.addDays(TODAY, 3) });
  st.progress.w0003 = word(3);
  const c = ctx(order, { rng: E.seeded(5) });
  const picks = Array.from({ length: 40 }, () => E.randomNext(st, c));
  assert.ok(picks.every((p) => p.id === "w0002"));
  assert.deepEqual([...new Set(picks.map((p) => p.ex))].sort(), ["5", "5a"]);
  assert.equal(E.randomNext({ tick: 0, last: null, progress: { w0003: word(3) } }, c).done, true);
});

test("RANDOM: a correct answer changes nothing in the schedule; a wrong one sends the word back", () => {
  const due = E.addDays(TODAY, 4);
  const st = { tick: 20, last: null, progress: { a: word(5, { iv: 4, due, at: 3 }) } };
  const before = { ...st.progress.a };
  assert.equal(E.randomAnswer(st, "a", true, ctx(["a"])).relearn, false);
  const after = st.progress.a;
  assert.deepEqual([after.s, after.iv, after.due, after.at, after.p], [before.s, before.iv, due, 3, 0]);
  assert.equal(E.randomAnswer(st, "a", false, ctx(["a"])).relearn, true);
  const e = st.progress.a;
  assert.deepEqual([e.s, e.due, e.p, e.f, e.clean, e.iv], [5, null, 0, 0, false, 3]);
  assert.ok(between(e.at, E.GAP_BAD, st.tick));
  const st1 = { tick: 0, last: null, progress: { a: word(5, { iv: 1, due }) } };
  E.randomAnswer(st1, "a", false, ctx(["a"]));
  assert.equal(st1.progress.a.iv, 1, "never below 1");
});

/* ---------------- word card actions and summaries ---------------- */

test("'I know this' learns a new word at once: review stage done with the longest interval, no exercise", () => {
  const st = { tick: 77, last: "b", progress: { b: word(1, { at: 200 }) } };
  const res = E.markLearned(st, "a", TODAY);
  const e = st.progress.a;
  assert.deepEqual([e.s, e.p, e.f, e.clean, e.iv, e.due], [5, 0, 0, true, E.MAX_IV, E.addDays(TODAY, 5)]);
  assert.deepEqual([e.n, e.w, st.tick, st.last], [0, 0, 77, "b"], "no exercise is counted");
  assert.deepEqual(res, { prev: null, counted: true });
  assert.equal(E.wordStatus(e), "mastered");
  assert.ok(E.isResting(e, E.addDays(TODAY, 4)) && !E.isResting(e, E.addDays(TODAY, 5)), "back in 5 days");
  assert.equal(E.next(st, ctx(["a", "b"])).id, "b", "it left the queue");
});

test("'I know this' on a word in learning keeps its totals; on a learned word it is not counted again", () => {
  const st = { tick: 10, last: null, progress: { a: word(3, { f: 1, clean: false, n: 4, w: 1, at: 30 }) } };
  const res = E.markLearned(st, "a", TODAY);
  assert.equal(res.counted, true);
  assert.deepEqual(res.prev, word(3, { f: 1, clean: false, n: 4, w: 1, at: 30 }));
  assert.deepEqual([st.progress.a.n, st.progress.a.w, st.progress.a.iv], [4, 1, 5]);
  assert.equal(E.markLearned(st, "a", TODAY).counted, false, "already learned");
  const dropped = { tick: 0, last: null, progress: { a: word(4, { n: 9 }) } }; // fell out of review: iv = 0
  assert.equal(E.markLearned(dropped, "a", TODAY).counted, true);
  const resting = { tick: 0, last: null, progress: { a: word(5, { iv: 2, due: E.addDays(TODAY, 1) }) } };
  assert.equal(E.markLearned(resting, "a", TODAY).counted, false);
  assert.equal(resting.progress.a.due, E.addDays(TODAY, 5));
});

test("undo of 'I know this' restores the previous state exactly, or makes the word new again", () => {
  const before = word(2, { f: 1, at: 44, n: 3, w: 1 });
  const st = { tick: 10, last: null, progress: { a: { ...before } } };
  const { prev } = E.markLearned(st, "a", TODAY);
  E.undoWord(st, "a", prev);
  assert.deepEqual(st.progress.a, before);
  const st2 = { tick: 10, last: null, progress: {} };
  E.undoWord(st2, "n", E.markLearned(st2, "n", TODAY).prev);
  assert.deepEqual(st2.progress, {});
});

test("'learn again' makes the word new", () => {
  const st = { tick: 0, last: "a", progress: { a: word(5, { iv: 3 }) } };
  E.resetWord(st, "a");
  assert.deepEqual([st.progress.a, st.last], [undefined, null]);
});

test("queueSummary counts new, by step, due, resting and mastered words of the enabled sets", () => {
  const order = ids(8);
  const st = { tick: 0, last: null, progress: {} };
  st.progress.w0001 = word(0);
  st.progress.w0002 = word(3);
  st.progress.w0003 = word(5, { iv: 2 }); // reviewing
  st.progress.w0004 = word(5, { iv: 5, due: E.addDays(TODAY, 1) });
  st.progress.w0005 = word(5, { iv: 1, due: E.addDays(TODAY, 3) });
  st.progress.w0999 = word(2); // not in the enabled sets
  const q = E.queueSummary(st, order, TODAY);
  assert.deepEqual(q.steps, [1, 0, 0, 1, 0, 1]);
  assert.deepEqual([q.fresh, q.active, q.due, q.resting, q.tomorrow, q.learned, q.mastered], [3, 3, 1, 2, 1, 3, 1]);
  assert.deepEqual(
    ["w0006", "w0001", "w0003", "w0004"].map((id) => E.wordStatus(st.progress[id])),
    ["new", "learning", "learned", "mastered"],
  );
});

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

const W = (w, extra = {}) => ({ id: w, w, a: [], pl: null, fem: null, ru: w, pos: "noun", ...extra });

test("vowel blanking: 2 / 3 / 4 blanks by length, never more than there are vowels, at least 1", () => {
  const rng = E.seeded(11);
  const cases = [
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
        b.blanks.map((p) => [...w][p].toLowerCase()),
      );
      assert.ok(
        b.need.every((c) => b.options.includes(c)),
        "every needed letter has a button",
      );
      assert.ok(b.options.length <= 6 && new Set(b.options).size === b.options.length);
      if (w !== "SMS") assert.ok(b.blanks.every((p) => X.VOWELS.includes([...w][p].toLowerCase())));
    }
  }
  assert.equal(X.blankVowels("Ärger", rng).options.length, 6);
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
  ]) {
    for (let i = 0; i < 20; i++) {
      const t4 = X.buildTiles(w, rng, true);
      const extra = t4.tiles.length - [...w].length;
      assert.equal(extra, n, w);
      const letters = new Set(w.toLowerCase());
      const counts = {};
      for (const x of t4.tiles) counts[x.ch] = (counts[x.ch] || 0) + 1;
      for (const c of w) counts[c]--;
      const foreign = Object.entries(counts).flatMap(([c, k]) => Array(k).fill(c));
      assert.equal(foreign.length, n);
      assert.ok(
        foreign.every((c) => !letters.has(c)),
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
    assert.ok(["Nacht", "Woche"].includes(d.w), d.w);
  }
  assert.equal(X.distractor([W("a"), W("b", { pos: "verb" })], 0, E.seeded(1)).w, "b", "any word if no same pos");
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
    ["0", "1", "2", "3", "4", "5", "5a"].map((l) => X.asksArticle(tag, l, true)),
    [false, false, false, true, true, false, true],
  );
  assert.equal(X.asksArticle(tag, "3", false), false, "setting off");
  assert.equal(X.asksArticle(W("Schweiz"), "3", true), false, "no article known");
  assert.ok(X.articleRight(W("Joghurt", { a: ["der", "das"] }), "das"));
});

/* ---------------- statistics ---------------- */

test("time counts only between interactions at most 60 s apart", () => {
  assert.equal(ST.activeGap(0, 5000), 0, "no previous interaction");
  assert.equal(ST.activeGap(1000, 31000), 30000);
  assert.equal(ST.activeGap(1000, 61000), 60000);
  assert.equal(ST.activeGap(1000, 61001), 0);
  const days = {};
  ST.addTime(days, TODAY, 30000);
  ST.addTime(days, TODAY, 0);
  assert.equal(days[TODAY].ms, 30000);
});

test("'I know this' counts a learned word, not an exercise; its undo takes it back", () => {
  const days = { [TODAY]: { ...ST.emptyDay(), ms: 5000, ex: 3, ok: 2, learned: 1 } };
  ST.countMarked(days, TODAY, 1);
  assert.deepEqual(days[TODAY], { ms: 5000, ex: 3, ok: 2, new: 0, learned: 2, reviewed: 0 });
  ST.countMarked(days, TODAY, -1);
  assert.deepEqual(days[TODAY], { ms: 5000, ex: 3, ok: 2, new: 0, learned: 1, reviewed: 0 });
  ST.countMarked(days, "2026-03-28", 1);
  assert.equal(days["2026-03-28"].learned, 1);
});

test("countAnswer records exercises, correct answers, new, learned and reviewed words", () => {
  const days = {};
  ST.countAnswer(days, TODAY, true, { isNew: true });
  ST.countAnswer(days, TODAY, false, {});
  ST.countAnswer(days, TODAY, true, { completed: "first" });
  ST.countAnswer(days, TODAY, true, { completed: "later" });
  assert.deepEqual(days[TODAY], { ms: 0, ex: 4, ok: 3, new: 1, learned: 1, reviewed: 1 });
});

test("streaks: current ends today or yesterday; longest over the whole history, across a month end", () => {
  const d = (ex) => ({ ...ST.emptyDay(), ex });
  const days = {
    "2026-01-30": d(3),
    "2026-01-31": d(1),
    "2026-02-01": d(5),
    "2026-02-02": d(0),
    "2026-03-25": d(2),
    "2026-03-26": d(2),
  };
  assert.deepEqual(ST.streaks(days, TODAY), { current: 2, longest: 3 });
  days[TODAY] = d(1);
  assert.deepEqual(ST.streaks(days, TODAY), { current: 3, longest: 3 });
  assert.deepEqual(ST.streaks(days, "2026-03-29"), { current: 0, longest: 3 });
});

test("calendar shades: 0, 1–4, 5–9, 10–19, 20+ completed words; time alone is the lightest", () => {
  const sh = (learned, reviewed, ms = 0, ex = 0) => ST.shade({ ...ST.emptyDay(), learned, reviewed, ms, ex });
  assert.deepEqual(
    [sh(0, 0), sh(0, 0, 5000), sh(1, 0), sh(2, 2), sh(3, 2), sh(9, 0), sh(5, 5), sh(19, 0), sh(10, 10), sh(50, 0)],
    [0, 1, 1, 1, 2, 2, 3, 3, 4, 4],
  );
  assert.equal(ST.shade(undefined), 0);
});

test("calendar: 26 week columns, Monday first, today in the last column, no days after today", () => {
  assert.equal(ST.weekday("2026-03-23"), 0, "a Monday");
  assert.equal(ST.weekday("2026-03-29"), 6, "a Sunday");
  const cal = ST.calendar({ [TODAY]: { ...ST.emptyDay(), learned: 12 } }, TODAY);
  assert.equal(cal.length, 26);
  assert.ok(cal.every((c) => c.days.length === 7 && ST.weekday(c.monday) === 0));
  const last = cal[25];
  assert.equal(last.monday, "2026-03-23");
  assert.deepEqual(last.days[4], { day: TODAY, shade: 3, today: true }, "Friday 27 March");
  assert.deepEqual(last.days.slice(5), [null, null]);
  assert.equal(cal[0].monday, E.addDays("2026-03-23", -175));
  const allDays = cal.flatMap((c) => c.days.filter(Boolean).map((x) => x.day));
  assert.equal(new Set(allDays).size, allDays.length, "no day twice over the time switches");
  assert.equal(E.daysBetween(allDays[0], allDays.at(-1)), allDays.length - 1, "no day missing");
});

/* ---------------- import check ---------------- */

const known = new Set(["w0001", "w0002", "w0003"]);
const SETS = ["a1-core", "a1-extra"];
function backup() {
  return {
    app: "deutsch-a1",
    format: 1,
    exported: "2026-03-27T08:00:00.000Z",
    settings: { ...DEFAULT_SETTINGS, lang: "en", sets: { "a1-extra": true } },
    learn: {
      tick: 12,
      last: "w0002",
      progress: { w0001: word(5, { iv: 1, due: "2026-03-28", n: 9, w: 2 }), w0002: word(2) },
    },
    days: { [TODAY]: { ms: 60000, ex: 12, ok: 10, new: 2, learned: 1, reviewed: 0 } },
  };
}

test("checkBackup accepts an export", () => {
  assert.deepEqual(checkBackup(backup(), known, SETS), []);
});

test("checkBackup rejects broken exports", () => {
  const breakers = {
    "another app": (b) => (b.app = "other"),
    "unknown language": (b) => (b.settings.lang = "xx"),
    "unknown theme": (b) => (b.settings.theme = "blue"),
    "unknown set": (b) => (b.settings.sets.a2 = true),
    "set switch as text": (b) => (b.settings.sets["a1-core"] = "on"),
    "unknown setting": (b) => (b.settings.extra = true),
    "unknown word": (b) => (b.learn.progress.w9999 = word(1)),
    "step out of range": (b) => (b.learn.progress.w0001.s = 6),
    "interval out of range": (b) => (b.learn.progress.w0001.iv = 9),
    "bad due day": (b) => (b.learn.progress.w0001.due = "tomorrow"),
    "missing field": (b) => delete b.learn.progress.w0002.clean,
    "extra field": (b) => (b.learn.progress.w0002.x = 1),
    "more wrong than answers": (b) => (b.learn.progress.w0001.w = 99),
    "tick as text": (b) => (b.learn.tick = "12"),
    "unknown last word": (b) => (b.learn.last = "w9999"),
    "bad day key": (b) => (b.days.yesterday = b.days[TODAY]),
    "more correct than exercises": (b) => (b.days[TODAY].ok = 99),
    "no days": (b) => delete b.days,
    "unknown key": (b) => (b.extra = 1),
  };
  for (const [name, breakIt] of Object.entries(breakers)) {
    const b = backup();
    breakIt(b);
    assert.notDeepEqual(checkBackup(b, known, SETS), [], name);
  }
  assert.deepEqual(checkBackup(null, known, SETS), ["not a JSON object"]);
});

// Progress stored by an earlier version (tools/fixtures/progress-v1.json, captured from the running app) must
// load and import unchanged: same storage keys, same shape.
test("progress saved by an earlier version loads and imports unchanged", async () => {
  const fx = JSON.parse(fs.readFileSync(new URL("fixtures/progress-v1.json", import.meta.url)));
  const wordIds = new Set(JSON.parse(fs.readFileSync(new URL("../data/words.json", import.meta.url))).map((w) => w.id));
  assert.deepEqual(checkBackup(fx.exported, wordIds, SETS), []);
  const mem = new Map(Object.entries(fx.localStorage));
  const writes = [];
  globalThis.localStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => writes.push(k) && mem.set(k, v),
    removeItem: (k) => writes.push(k) && mem.delete(k),
  };
  try {
    const store = await import("../app/js/store.js?compat");
    assert.deepEqual(store.S.learn, fx.exported.learn);
    assert.deepEqual(store.S.days, fx.exported.days);
    assert.deepEqual(store.S.settings, fx.exported.settings);
    assert.deepEqual(writes, [], "loading writes nothing");
    store.save("learn", "days", "settings");
    for (const k of ["learn", "days", "settings"])
      assert.deepEqual(JSON.parse(mem.get("da1:v1:" + k)), fx.exported[k], `${k} is saved back in the same shape`);
    assert.deepEqual(store.importData(fx.exported, wordIds, SETS), []);
    assert.deepEqual(store.S.learn, fx.exported.learn);
  } finally {
    delete globalThis.localStorage;
  }
});

/* ---------------- interface strings ---------------- */

test("every interface language has the keys and placeholders of Russian, and plural forms", () => {
  const vars = (v) =>
    (typeof v === "string" ? [v] : Object.values(v))
      .flatMap((s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))
      .sort()
      .filter((x, i, a) => a.indexOf(x) === i)
      .join(",");
  assert.deepEqual(Object.keys(STR).sort(), Object.keys(LANGS).sort());
  for (const lang of Object.keys(LANGS)) {
    assert.deepEqual(Object.keys(STR[lang]).sort(), Object.keys(STR.ru).sort(), lang);
    for (const [k, v] of Object.entries(STR.ru)) {
      assert.equal(typeof STR[lang][k], typeof v, `${lang} ${k}`);
      assert.equal(vars(STR[lang][k]), vars(v), `${lang} ${k} placeholders`);
      if (typeof v !== "string") {
        const cats = new Intl.PluralRules(LANGS[lang].locale).resolvedOptions().pluralCategories;
        assert.ok(
          cats.every((c) => c in STR[lang][k]),
          `${lang} ${k} has every plural form`,
        );
      }
    }
  }
  setLang("ru");
  assert.equal(tn("words", 1), "1 слово");
  assert.equal(tn("words", 3), "3 слова");
  assert.equal(tn("words", 11), "11 слов");
  assert.equal(tn("days", 21), "21 день");
  setLang("en");
  assert.equal(tn("days", 1), "1 day");
  assert.equal(t("done.set.on", { title: "A2" }), "Turn on “A2”");
  setLang("ru");
});
