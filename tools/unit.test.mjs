// Unit tests for the app's pure logic: the learning engine (app/js/engine.js, DESIGN 6.2–6.4) rule by rule,
// exercise building and answer comparison (exercises.js), statistics (stats.js), word sets (sets.js), the
// stored progress and the backup check (store.js) and the interface strings (i18n.js).
// Usage: node --test tools/unit.test.mjs   (or `make test`; builds the app into a temporary directory once)
process.env.TZ = "Europe/Berlin"; // the dates below cross the summer and winter time switches

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import * as E from "../app/js/engine.js";
import * as X from "../app/js/exercises.js";
import * as ST from "../app/js/stats.js";
import * as SE from "../app/js/sets.js";
import * as F from "../app/js/forms.js";
import * as L from "../app/js/legacy.js";
import * as FSRS from "../app/js/fsrs.js";
import { checkBackup, DEFAULT_SETTINGS } from "../app/js/store.js";
import { loadBuiltinSets } from "./builtin_sets.mjs";
import { LANGS, STR, setLang, t, tn } from "../app/js/i18n.js";

const TODAY = "2026-03-27";
const ids = (n, from = 1) => Array.from({ length: n }, (_, i) => `w${String(i + from).padStart(4, "0")}`);
const ctx = (order, extra = {}) => ({ order, today: TODAY, rng: E.seeded(1), ...extra });
const word = (s, extra = {}) => ({ ...E.fresh(0), s, ...extra });
const between = (v, [lo, hi], base) => v >= base + lo && v <= base + hi;
const r4 = (x) => Math.round(x * 1e4) / 1e4; // the engine stores st and df to 4 decimals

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

test("learned for the first time: 5 and 5a passed; first('good') without a wrong answer, else first('hard') (14.3)", () => {
  const cases = [
    [0, "good", 1, E.TARGET],
    [3, "hard", 1, E.TARGET],
    [0, "good", 2, 0.9], // the learner's target comes in through the context
    [0, "good", 1, 0.5], // a target that is not offered: the default
  ];
  for (const [w, grade, want, target] of cases) {
    const st = { tick: 0, last: null, progress: { a: word(5, { p: E.BIT_GAP, n: 9, w }) } };
    const res = E.answer(st, "a", "5a", true, ctx(["a"], { target }));
    const e = st.progress.a;
    const first = FSRS.first(grade);
    assert.deepEqual([e.st, e.df, e.lr], [r4(first.S), r4(first.D), TODAY], `${grade}: the state of the model`);
    assert.equal(e.iv, want, `${grade} at ${target}`);
    assert.equal(e.due, E.addDays(TODAY, want));
    assert.deepEqual([e.p, e.clean, res.completed], [0, true, "first"]);
    assert.ok(E.isResting(e, TODAY));
    assert.ok(!E.isResting(e, E.addDays(TODAY, want)), "awake on its day");
  }
  // one of the two is not enough the first time
  const st = { tick: 0, last: null, progress: { a: word(5) } };
  assert.equal(E.answer(st, "a", "5", true, ctx(["a"])).completed, null);
  assert.equal(st.progress.a.st, undefined, "no memory before the word is learned");
});

test("a review of a learned word is one exercise, 5 or 5a: right at the first answer grows the rest (14.3)", () => {
  const lr = E.addDays(TODAY, -8);
  for (const ex of ["5", "5a"]) {
    const st = { tick: 0, last: null, progress: { a: word(5, { iv: 8, st: 19.83, df: 2.12, lr, n: 20, w: 1 }) } };
    const res = E.answer(st, "a", ex, true, ctx(["a"]));
    const e = st.progress.a;
    const mem = FSRS.review({ S: 19.83, D: 2.12 }, 8, true);
    assert.equal(res.completed, "later");
    assert.deepEqual([e.st, e.df, e.lr, e.p, e.clean], [r4(mem.S), r4(mem.D), TODAY, 0, true]);
    const [lo, hi] = FSRS.fuzzRange(19); // the rest of 14.1 after 8 days, spread
    assert.equal(FSRS.interval(e.st, E.TARGET), 19);
    assert.ok(e.iv >= lo && e.iv <= hi, `rest ${e.iv}`);
    assert.equal(e.due, E.addDays(TODAY, e.iv));
  }
  // a review done late counts for more (14.1: due after 8 days, still known after 30: 39 days, not 19)
  const st = {
    tick: 0,
    last: null,
    progress: { a: word(5, { iv: 8, st: 19.83, df: 2.12, lr: E.addDays(TODAY, -30) }) },
  };
  E.answer(st, "a", "5", true, ctx(["a"]));
  assert.equal(FSRS.interval(st.progress.a.st, E.TARGET), 39);
});

test("a wrong first answer in a review: one wrong review of the model, the word stays until it is right (14.3)", () => {
  const lr = E.addDays(TODAY, -19);
  const st = { tick: 0, last: null, progress: { a: word(5, { iv: 19, st: 48.2, df: 2.1, lr, n: 30, w: 2 }) } };
  E.answer(st, "a", "5a", false, ctx(["a"]));
  const e = st.progress.a;
  const mem = FSRS.review({ S: 48.2, D: 2.1 }, 19, false);
  assert.deepEqual([e.st, e.df, e.lr, e.clean, e.s, e.due], [r4(mem.S), r4(mem.D), TODAY, false, 5, null]);
  assert.ok(e.st < 48.2 && e.df > 2.1, "a wrong review cuts S and raises D");
  const res = E.answer(st, "a", "5", true, ctx(["a"]));
  assert.equal(res.completed, "later");
  assert.deepEqual([e.st, e.df, e.lr], [r4(mem.S), r4(mem.D), TODAY], "the right answer after it changes nothing");
  assert.equal(e.iv, FSRS.interval(e.st, E.TARGET), "it rests interval(S) days");
});

test("the drop rule in a review keeps st and df: learned again through the steps, then a later review (14.3)", () => {
  const lr = E.addDays(TODAY, -8);
  const st = { tick: 0, last: null, progress: { a: word(5, { iv: 8, st: 19.83, df: 2.12, lr, n: 30, w: 2 }) } };
  E.answer(st, "a", "5", false, ctx(["a"]));
  const after = { st: st.progress.a.st, df: st.progress.a.df, lr: st.progress.a.lr };
  const res = E.answer(st, "a", "5a", false, ctx(["a"]));
  const e = st.progress.a;
  assert.deepEqual([res.dropped, e.s, e.iv, e.p], [true, 4, 0, 0]);
  assert.deepEqual({ st: e.st, df: e.df, lr: e.lr }, after, "the second wrong answer of the waking changes nothing");
  assert.equal(E.wordStatus(e), "learning");
  E.answer(st, "a", "4", true, ctx(["a"]));
  assert.equal(E.exerciseFor(e, E.seeded(1)), "5", "both 5 and 5a again");
  assert.equal(E.answer(st, "a", "5", true, ctx(["a"])).completed, null);
  const done = E.answer(st, "a", "5a", true, ctx(["a"]));
  assert.equal(done.completed, "later", "not a newly learned word");
  assert.deepEqual({ st: e.st, df: e.df, lr: e.lr }, after);
  assert.equal(e.iv, FSRS.interval(e.st, E.TARGET));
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

test("a waking is graded once: a woken word is clean, its first answer the review, the rest of the day not", () => {
  const st = { tick: 0, last: null, progress: { a: word(5, { iv: 3, due: TODAY, clean: false, st: 7.32, df: 2.11 }) } };
  st.progress.a.lr = E.addDays(TODAY, -3);
  E.wake(st, TODAY, ["a"]);
  assert.equal(st.progress.a.clean, true);
  E.answer(st, "a", "5", false, ctx(["a"]));
  const once = st.progress.a.st;
  assert.equal(once, r4(FSRS.review({ S: 7.32, D: 2.11 }, 3, false).S));
  E.answer(st, "a", "5", true, ctx(["a"]));
  assert.equal(st.progress.a.st, once);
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
  const mem = { st: after.st, df: after.df, lr: after.lr };
  assert.deepEqual(
    [mem.st.toFixed(2), mem.lr],
    ["28.16", E.addDays(due, -4)],
    "an old 4-day word got its state (14.5)",
  );
  assert.equal(E.randomAnswer(st, "a", false, ctx(["a"])).relearn, true);
  const e = st.progress.a;
  assert.deepEqual([e.s, e.due, e.p, e.f, e.clean, e.iv], [5, null, 0, 0, false, 4], "iv keeps the last rest");
  assert.ok(between(e.at, E.GAP_BAD, st.tick));
  const wrong = FSRS.review({ S: mem.st, D: mem.df }, E.daysBetween(mem.lr, TODAY), false);
  assert.deepEqual([e.st, e.df, e.lr], [r4(wrong.S), r4(wrong.D), TODAY], "a wrong review of the model (14.3)");
  // back in the queue, graded for this waking: a mistake there does not count twice, a right answer rests it
  E.answer(st, "a", "5", false, ctx(["a"]));
  assert.equal(e.st, r4(wrong.S));
  E.answer(st, "a", "5a", true, ctx(["a"]));
  assert.deepEqual([e.iv, e.st], [FSRS.interval(r4(wrong.S), E.TARGET), r4(wrong.S)]);
});

/* ---------------- word card actions and summaries ---------------- */

test("'I know this' learns a new word at once: first('easy') and its rest, no exercise (14.3)", () => {
  const st = { tick: 77, last: "b", progress: { b: word(1, { at: 200 }) } };
  const res = E.markLearned(st, "a", TODAY);
  const e = st.progress.a;
  assert.deepEqual([e.s, e.p, e.f, e.clean, e.iv, e.due], [5, 0, 0, true, 3, E.addDays(TODAY, 3)]);
  assert.deepEqual([e.st, e.df, e.lr], [FSRS.W[3], 1, TODAY]);
  assert.deepEqual([e.n, e.w, st.tick, st.last], [0, 0, 77, "b"], "no exercise is counted");
  assert.deepEqual(res, { prev: null, counted: true, added: null });
  assert.equal(E.wordStatus(e), "learned");
  assert.ok(E.isResting(e, E.addDays(TODAY, 2)) && !E.isResting(e, E.addDays(TODAY, 3)), "back in 3 days");
  assert.equal(E.next(st, ctx(["a", "b"])).id, "b", "it left the queue");
  // with the engine's rng the rest is spread over the fuzz range of 3 days; the target sets it as for any rest
  const days = new Set();
  for (let i = 1; i < 40; i++) {
    const s2 = { tick: 0, last: null, progress: {} };
    E.markLearned(s2, "a", TODAY, "word", { rng: E.seeded(i) });
    days.add(s2.progress.a.iv);
  }
  assert.deepEqual([...days].sort(), [2, 3, 4]);
  const s3 = { tick: 0, last: null, progress: {} };
  E.markLearned(s3, "a", TODAY, "word", { target: 0.9 });
  assert.equal(s3.progress.a.iv, 8);
});

test("'I know this' on a word in learning keeps its totals; on a learned word it is not counted again", () => {
  const st = { tick: 10, last: null, progress: { a: word(3, { f: 1, clean: false, n: 4, w: 1, at: 30 }) } };
  const res = E.markLearned(st, "a", TODAY);
  assert.equal(res.counted, true);
  assert.deepEqual(res.prev, word(3, { f: 1, clean: false, n: 4, w: 1, at: 30 }));
  assert.deepEqual([st.progress.a.n, st.progress.a.w, st.progress.a.iv, st.progress.a.st], [4, 1, 3, FSRS.W[3]]);
  assert.equal(E.markLearned(st, "a", TODAY).counted, false, "already learned");
  const dropped = { tick: 0, last: null, progress: { a: word(4, { n: 9 }) } }; // fell out of review: iv = 0
  assert.equal(E.markLearned(dropped, "a", TODAY).counted, true);
  const resting = { tick: 0, last: null, progress: { a: word(5, { iv: 2, due: E.addDays(TODAY, 1) }) } };
  assert.equal(E.markLearned(resting, "a", TODAY).counted, false);
  assert.equal(resting.progress.a.due, E.addDays(TODAY, 3));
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

test("'I know this' on a young word: the next new word takes its place at once, due now", () => {
  const order = ids(15);
  const ctx = { order };
  const young = (n) => Object.fromEntries(order.slice(0, n).map((id, i) => [id, word(i % 3, { at: 20 + i })]));
  // a young word of the queue: the next new word (w0011) comes in at step 0, due now
  let st = { tick: 30, last: null, progress: young(10) };
  let r = E.markLearned(st, "w0002", TODAY, "word", ctx);
  assert.equal(r.added, "w0011");
  assert.deepEqual([st.progress.w0011.s, st.progress.w0011.at, st.progress.w0011.n], [0, 30, 0]);
  assert.equal(
    order.filter((id) => E.isActive(st.progress[id]) && st.progress[id].s <= 2).length,
    10,
    "as many young words as before",
  );
  // not for a word at step 3 or higher, a learned or resting word, or one never introduced
  st = { tick: 30, last: null, progress: { ...young(10), w0003: word(3) } };
  assert.equal(E.markLearned(st, "w0003", TODAY, "word", ctx).added, null, "step 3");
  st = { tick: 30, last: null, progress: { ...young(10), w0003: word(1, { iv: 2 }) } };
  assert.equal(E.markLearned(st, "w0003", TODAY, "word", ctx).added, null, "learned once");
  st = { tick: 30, last: null, progress: { ...young(10), w0003: word(5, { iv: 2, due: "2099-01-01" }) } };
  assert.equal(E.markLearned(st, "w0003", TODAY, "word", ctx).added, null, "resting");
  st = { tick: 30, last: null, progress: young(10) };
  assert.equal(E.markLearned(st, "w0014", TODAY, "word", ctx).added, null, "never introduced");
  // not without room, not without new words, not without the order
  const full = ids(E.MAX_ACTIVE + 2);
  st = {
    tick: 30,
    last: null,
    progress: Object.fromEntries(full.slice(0, E.MAX_ACTIVE + 1).map((id) => [id, word(1)])),
  };
  assert.equal(E.markLearned(st, full[0], TODAY, "word", { order: full }).added, null, "no room");
  st = { tick: 30, last: null, progress: young(15) };
  assert.equal(E.markLearned(st, "w0001", TODAY, "word", ctx).added, null, "no new words left");
  st = { tick: 30, last: null, progress: young(10) };
  assert.equal(E.markLearned(st, "w0001", TODAY).added, null, "no context: as before");
  // undo: the word as it was, the replacement gone again; it stays once answered or while on the screen
  st = { tick: 30, last: null, progress: young(10) };
  const before = structuredClone(st.progress);
  r = E.markLearned(st, "w0002", TODAY, "word", ctx);
  E.undoWord(st, "w0002", r.prev, r.added);
  assert.deepEqual(st.progress, before, "undo restores exactly");
  r = E.markLearned(st, "w0002", TODAY, "word", ctx);
  E.answer(st, r.added, "0", true, { today: TODAY, rng: E.seeded(1) });
  E.undoWord(st, "w0002", r.prev, r.added);
  assert.ok(st.progress.w0011 && st.progress.w0011.n === 1, "an answered replacement stays");
  st = { tick: 30, last: null, progress: young(10) };
  r = E.markLearned(st, "w0002", TODAY, "word", ctx);
  E.undoWord(st, "w0002", r.prev, r.added, true);
  assert.ok(st.progress.w0011, "kept while it is on the screen");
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
  st.progress.w0004 = word(5, { iv: E.MATURE_IV, due: E.addDays(TODAY, 1) }); // mastered: a rest of 21 days
  st.progress.w0005 = word(5, { iv: E.MATURE_IV - 1, due: E.addDays(TODAY, 3) }); // learned
  st.progress.w0999 = word(2); // not in the enabled sets
  const q = E.queueSummary(st, order, TODAY);
  assert.deepEqual(q.steps, [1, 0, 0, 1, 0, 1]);
  assert.deepEqual([q.fresh, q.active, q.due, q.resting, q.tomorrow, q.learned, q.mastered], [3, 3, 1, 2, 1, 3, 1]);
  assert.deepEqual(
    ["w0006", "w0001", "w0003", "w0004"].map((id) => E.wordStatus(st.progress[id])),
    ["new", "learning", "learned", "mastered"],
  );
});

/* ---------------- 14 the review schedule: fsrs.js and the engine ---------------- */

// tools/fixtures/fsrs-vectors.json: numbers of the reference implementation (py-fsrs), made by
// tools/fsrs_vectors.py (its header says how).
let vectors = null;
const fsrsVectors = () =>
  (vectors ??= JSON.parse(fs.readFileSync(new URL("fixtures/fsrs-vectors.json", import.meta.url))));
const close = (a, b, what) => assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)), `${what}: ${a} vs ${b}`);

test("fsrs.js: the parameters, first states, recall and reviews of the reference implementation", () => {
  const VECTORS = fsrsVectors();
  assert.match(VECTORS.source, /fsrs 6\./);
  assert.deepEqual([...FSRS.W], VECTORS.parameters);
  assert.equal(FSRS.W.length, 21);
  for (const [grade, want] of Object.entries(VECTORS.first)) {
    const got = FSRS.first(grade);
    close(got.S, want.S, `first ${grade} S`);
    close(got.D, want.D, `first ${grade} D`);
  }
  for (const r of VECTORS.recall) close(FSRS.recall(r.t, r.S), r.R, `recall ${r.t} ${r.S}`);
  assert.ok(VECTORS.review.length > 200);
  for (const r of VECTORS.review) {
    const got = FSRS.review({ S: r.S, D: r.D }, r.t, r.grade);
    close(got.S, r.S2, `S after ${r.grade} at ${r.t} from ${r.S}/${r.D}`);
    close(got.D, r.D2, `D after ${r.grade} at ${r.t} from ${r.S}/${r.D}`);
  }
  // a right review is "good", a wrong one "again"
  const s = { S: 19.83, D: 2.12 };
  assert.deepEqual(FSRS.review(s, 8, true), FSRS.review(s, 8, "good"));
  assert.deepEqual(FSRS.review(s, 8, false), FSRS.review(s, 8, "again"));
});

test("fsrs.js: intervals at the three targets, review chains and the fuzz range of the reference", () => {
  const VECTORS = fsrsVectors();
  for (const r of VECTORS.interval) assert.equal(FSRS.interval(r.S, r.target, r.max), r.days, `${r.S} at ${r.target}`);
  for (const r of VECTORS.chains) {
    let mem = FSRS.first(r.first);
    const rests = [];
    for (let i = 0; i < r.rests.length; i++) {
      rests.push(FSRS.interval(mem.S, r.target, 180));
      mem = FSRS.review(mem, rests.at(-1), true);
    }
    assert.deepEqual(rests, r.rests, `${r.first} at ${r.target}`);
  }
  for (const r of VECTORS.fuzz)
    for (const [x, days] of Object.entries(r.fuzzed))
      assert.equal(
        FSRS.fuzz(r.days, () => +x, r.max),
        days,
        `fuzz of ${r.days} (max ${r.max}) at ${x}`,
      );
  assert.equal(FSRS.fuzzRange(2), null, "no fuzz below 2.5 days");
  assert.deepEqual(FSRS.fuzzRange(3), [2, 4]);
  assert.equal(FSRS.roundHalfEven(2.5), 2);
  assert.equal(FSRS.roundHalfEven(3.5), 4);
});

test("DESIGN 14.1: the rests at 95 % without fuzz come out of fsrs.js", () => {
  const rests = (grade, n) => {
    let mem = FSRS.first(grade);
    const out = [];
    for (let i = 0; i < n; i++) {
      out.push(FSRS.interval(mem.S, E.TARGET, E.MAX_IV));
      mem = FSRS.review(mem, out.at(-1), true);
    }
    return out;
  };
  assert.deepEqual(rests("good", 7), [1, 3, 8, 19, 43, 89, 175], "learned without a wrong answer");
  assert.deepEqual(rests("hard", 7), [1, 2, 4, 8, 16, 30, 53], "learned with wrong answers");
  assert.deepEqual(rests("easy", 6), [3, 9, 23, 54, 117, 180], "'Уже знаю'");
  // the rest is 0.40 · S at 95 %; a word due after 8 days and still known after 30 rests 39 days, not 19
  assert.equal(Math.round(((0.95 ** (1 / FSRS.DECAY) - 1) / FSRS.FACTOR) * 100) / 100, 0.4);
  const at8 = { S: 19.83, D: 2.12 };
  assert.equal(FSRS.interval(at8.S, E.TARGET), 8);
  assert.equal(FSRS.interval(FSRS.review(at8, 8, true).S, E.TARGET), 19);
  assert.equal(FSRS.interval(FSRS.review(at8, 30, true).S, E.TARGET), 39);
  // never longer than MAX_IV, fuzz included
  assert.equal(FSRS.interval(1000, E.TARGET, E.MAX_IV), E.MAX_IV);
  assert.ok(FSRS.fuzz(E.MAX_IV, () => 0.999, E.MAX_IV) <= E.MAX_IV);
});

test("DESIGN 14.5: a learned word without st gets its state when first read, computed by fsrs.js", () => {
  // the table of 14.5: st by the old iv, for w = 0 and otherwise
  const table = {
    1: ["2.31", "1.29"],
    2: ["7.32", "4.55"],
    3: ["16.13", "10.47"],
    4: ["28.16", "18.70"],
    5: ["43.09", "28.99"],
  };
  // df is the first difficulty (2.12, 5.11), moved slightly by the mean reversion of every right review
  const dfs = {
    1: ["2.12", "5.11"],
    2: ["2.11", "5.10"],
    3: ["2.10", "5.09"],
    4: ["2.10", "5.08"],
    5: ["2.09", "5.07"],
  };
  for (const iv of [1, 2, 3, 4, 5]) {
    for (const [i, w] of [0, 2].entries()) {
      const due = E.addDays(TODAY, 2);
      const e = E.fitMemory(word(5, { iv, due, n: 10, w }));
      assert.deepEqual([e.st.toFixed(2), e.df.toFixed(2)], [table[iv][i], dfs[iv][i]], `iv ${iv}, w ${w}`);
      assert.deepEqual([e.lr, e.iv, e.due], [E.addDays(due, -iv), iv, due], "lr = due − iv; iv and due stay");
    }
  }
  // an old "5 days" word: its rest now would be 17 days; after its next right review on its day, 24
  const old = E.fitMemory(word(5, { iv: 5, due: TODAY, n: 10 }));
  assert.equal(FSRS.interval(old.st, E.TARGET), 17);
  assert.equal(FSRS.interval(FSRS.review({ S: old.st, D: old.df }, 5, true).S, E.TARGET), 24);
  // in the queue (no due): the day of its last answer, else today; never twice; a word in learning: nothing
  const t = new Date(2026, 2, 20, 18, 30).getTime();
  assert.equal(E.fitMemory(word(5, { iv: 2, t })).lr, "2026-03-20");
  assert.equal(E.fitMemory(word(5, { iv: 2 }), TODAY).lr, TODAY);
  assert.equal(E.fitMemory(word(5, { iv: 2 })).st, undefined, "no day known: left as it is");
  const has = word(5, { iv: 3, st: 9.9, df: 3, lr: "2026-03-01", due: TODAY });
  assert.deepEqual(E.fitMemory({ ...has }), has);
  assert.equal(E.fitMemory(word(3, { n: 4 })).st, undefined);
  // fit() does it on every read of the engine, and a woken word is fitted before its due day is cleared
  const st = { tick: 0, last: null, progress: { a: word(5, { iv: 4, due: TODAY, n: 9 }) } };
  E.wake(st, TODAY, ["a"]);
  assert.deepEqual([st.progress.a.due, st.progress.a.lr], [null, E.addDays(TODAY, -4)]);
});

test("DESIGN 14.4: mastered is a rest of MATURE_IV = 21 days or more; MAX_IV is 180", () => {
  assert.deepEqual([E.MATURE_IV, E.MAX_IV, E.TARGET, E.TARGETS], [21, 180, 0.95, [0.95, 0.93, 0.9]]);
  assert.equal(E.wordStatus(word(5, { iv: 20 })), "learned");
  assert.equal(E.wordStatus(word(5, { iv: 21 })), "mastered");
  assert.equal(E.wordStatus(word(4, { iv: 0, st: 50, df: 3, lr: TODAY })), "learning", "dropped out: learning");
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

test("article exercise (DESIGN 13): nouns with an article only; either of two articles is right", () => {
  const tisch = W("Tisch", { a: ["der"], pl: "Tische" });
  const mail = W("Mail", { a: ["die", "das"] });
  assert.ok(X.hasArticleExercise(tisch));
  assert.equal(X.hasArticleExercise(W("Schweiz")), false, "no article known");
  assert.equal(X.hasArticleExercise({ ...tisch, pos: "verb" }), false, "not a noun");
  assert.equal(X.hasArticleExercise({ ...tisch, a: undefined }), false, "no article field");
  assert.equal(X.hasArticleExercise(null), false);

  assert.deepEqual(X.buildArticleExercise(tisch), { noun: "Tisch", options: ["der", "die", "das"], right: ["der"] });
  assert.deepEqual(X.buildArticleExercise(mail).right, ["die", "das"], "right ones in button order");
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

/* ---------------- word sets: the check (DESIGN 10.1, docs/SET_FORMAT.md) ---------------- */

// The built-in sets as the build writes them: built once into a temporary directory.
const WEB = fs.mkdtempSync(path.join(os.tmpdir(), "da1-unit-"));
execFileSync("python3", [new URL("build_app.py", import.meta.url).pathname, path.join(WEB, "deu-trainer")], {
  stdio: "ignore",
});
const BUILT = loadBuiltinSets(WEB);
process.on("exit", () => fs.rmSync(WEB, { recursive: true, force: true }));
const sample = () => JSON.parse(fs.readFileSync(new URL("fixtures/sample-set.json", import.meta.url)));
const codes = (res) => res.problems.map((p) => p.code);

test("the smallest set file gets the defaults: one group 'main' with order 100, id = w, pos other", () => {
  const res = SE.checkSet({
    format: 1,
    id: "kurs-woche-01",
    title: "Kurs",
    words: [{ w: " Wohnung ", ru: "квартира" }],
  });
  assert.deepEqual(res.problems, []);
  assert.deepEqual(res.set.groups, [{ id: "main", title: "Kurs", order: 100 }]);
  assert.deepEqual(res.set.words[0], {
    id: "Wohnung",
    group: "main",
    w: "Wohnung",
    ru: "квартира",
    pos: "other",
    a: [],
    pl: null,
    fem: null,
    forms: [],
    ex: [],
  });
});

test("a full set file: groups with order, words default to the first group, examples with and without translation", () => {
  const res = SE.checkSet(sample());
  assert.deepEqual(res.problems, []);
  assert.deepEqual(res.warnings, []);
  const set = res.set;
  assert.deepEqual(set.title, { ru: "Курс: осень", en: "Course: autumn" });
  assert.deepEqual(
    set.groups.map((g) => [g.id, g.order]),
    [
      ["woche-01", 1],
      ["woche-02", 2],
    ],
  );
  const byId = Object.fromEntries(set.words.map((w) => [w.id, w]));
  assert.equal(byId.mieten.group, "woche-01", "no group: the first group");
  assert.equal(byId.Feierabend.group, "woche-02");
  assert.deepEqual(byId.wohnung.ex, [
    ["Die [[Wohnung]] ist groß.", "Квартира большая."],
    ["Ich suche eine [[Wohnung]].", null],
  ]);
  assert.deepEqual(byId.wohnung.a, ["die"]);
  assert.equal(byId.Vermieter.fem, "die Vermieterin, -nen");
  const text = JSON.stringify(sample());
  assert.deepEqual(SE.parseSet(text).set, set, "parseSet = JSON.parse + checkSet");
  assert.deepEqual(SE.parseSet(text).file, sample(), "parseSet returns the file as it is, to be stored");
});

test("the check rejects a broken file and says which word and which field", () => {
  const base = () => ({
    format: 1,
    id: "kurs",
    title: "T",
    words: [
      { w: "Haus", ru: "дом" },
      { w: "Baum", ru: "дерево" },
    ],
  });
  const cases = {
    format: [(f) => (f.format = 2), "format"],
    "set id with capitals": [(f) => (f.id = "Kurs"), "setId"],
    "set id of 41 characters": [(f) => (f.id = "a".repeat(41)), "setId"],
    "no title": [(f) => delete f.title, "title"],
    "empty title object": [(f) => (f.title = { ru: " " }), "title"],
    "groups not a list": [(f) => (f.groups = {}), "groups"],
    "group twice": [(f) => (f.groups = [{ id: "a" }, { id: "a" }]), "groupDup"],
    "bad group id": [(f) => (f.groups = [{ id: "Woche 1" }]), "groupId"],
    "group order as text": [(f) => (f.groups = [{ id: "a", order: "1" }]), "groupOrder"],
    "no words": [(f) => (f.words = []), "words"],
    "word without ru": [(f) => delete f.words[1].ru, "wordMissing"],
    "word without w": [(f) => (f.words[1].w = ""), "wordMissing"],
    "same id twice (default id = w)": [(f) => (f.words[1].w = "Haus"), "wordDup"],
    "unknown group": [(f) => (f.words[1].group = "x"), "wordGroup"],
    "article not der/die/das": [(f) => (f.words[1].a = ["dem"]), "wordArticle"],
    "unbalanced mark": [(f) => (f.words[1].ex = [["Der [[Baum ist alt."]]), "wordExample"],
    "example of three parts": [(f) => (f.words[1].ex = [["a", "b", "c"]]), "wordExample"],
    "forms not a list": [(f) => (f.words[1].forms = "Bäume"), "wordField"],
    "plural not text": [(f) => (f.words[1].pl = 3), "wordField"],
    "word id of 81 characters": [(f) => (f.words[1].id = "x".repeat(81)), "wordId"],
    "control character in an id": [(f) => (f.words[1].id = "a\u0007b"), "wordId"],
  };
  for (const [name, [breakIt, code]] of Object.entries(cases)) {
    const f = base();
    breakIt(f);
    const res = SE.checkSet(f);
    assert.equal(res.set, null, name);
    assert.ok(codes(res).includes(code), `${name}: ${JSON.stringify(res.problems)}`);
  }
  const f = base();
  delete f.words[1].ru;
  assert.deepEqual(SE.checkSet(f).problems, [{ code: "wordMissing", n: 2, word: "Baum", field: "ru" }]);
  assert.deepEqual(codes(SE.parseSet("{ nope")), ["json"]);
  assert.deepEqual(codes(SE.parseSet("[1]")), ["notObject"]);
  const many = base();
  many.words = Array.from({ length: SE.MAX_WORDS + 1 }, (_, i) => ({ w: "w" + i, ru: "r" }));
  assert.deepEqual(codes(SE.checkSet(many)), ["tooMany"]);
  assert.deepEqual(codes(SE.parseSet(" ".repeat(SE.MAX_BYTES) + "{}")), ["tooBig"]);
  const broken = base();
  broken.words = Array.from({ length: 30 }, () => ({ w: "x" }));
  const res = SE.checkSet(broken);
  assert.equal(res.problems.length, SE.MAX_PROBLEMS + 1);
  assert.deepEqual(res.problems.at(-1), { code: "more", count: 30 - SE.MAX_PROBLEMS });
});

test("unknown fields are warnings, not problems; lenient spellings are accepted", () => {
  const res = SE.checkSet({
    format: 1,
    id: "k",
    title: "T",
    extra: 1,
    words: [{ w: "Haus", ru: "дом", note: "x", id: 7, a: "das", ex: ["Das [[Haus]] ist alt."] }],
  });
  assert.deepEqual(res.problems, []);
  assert.deepEqual(
    res.warnings.map((w) => w.code),
    ["unknownField", "unknownWordField"],
  );
  assert.deepEqual(
    [res.set.words[0].id, res.set.words[0].a, res.set.words[0].ex],
    ["7", ["das"], [["Das [[Haus]] ist alt.", null]]],
  );
});

test("every problem code of the check has a text in every language", () => {
  const all = [
    "json",
    "tooBig",
    "notObject",
    "format",
    "setId",
    "title",
    "groups",
    "groupNotObject",
    "groupId",
    "groupDup",
    "groupTitle",
    "groupOrder",
    "words",
    "tooMany",
    "wordNotObject",
    "wordMissing",
    "wordField",
    "wordId",
    "wordDup",
    "wordGroup",
    "wordArticle",
    "wordExample",
    "wordConj",
    "wordConjSlot",
    "more",
  ];
  const src = fs.readFileSync(new URL("../app/js/sets.js", import.meta.url), "utf8");
  const used = [...src.matchAll(/code: "(\w+)"/g)].map((m) => m[1]).filter((c) => !SE.WARNING_CODES.includes(c));
  assert.deepEqual([...new Set(used)].sort(), [...all].sort(), "the list above is complete");
  for (const lang of Object.keys(LANGS)) for (const c of all) assert.ok(`setErr.${c}` in STR[lang], `${lang} ${c}`);
});

/* ---------------- word sets: identity, order, changes, links ---------------- */

test("identity of a word: '<set>:<word>', split at the first colon", () => {
  assert.equal(SE.uidOf("a1-core", "w0001"), "a1-core:w0001");
  assert.deepEqual(SE.splitUid("kurs:a:b"), { set: "kurs", word: "a:b" });
  assert.equal(SE.splitUid("w0001"), null);
  assert.ok(SE.isUid("a1-core:w0001"));
  assert.ok(!SE.isUid("w0001") && !SE.isUid("A1:w") && !SE.isUid("kurs:") && !SE.isUid("kurs:" + "x".repeat(81)));
});

test("learning order: group order first, then position in the file, then the set's place in the list", () => {
  const mk = (id, groups, words) => SE.checkSet({ format: 1, id, title: id, groups, words }).set;
  const a = mk(
    "a",
    [
      { id: "g1", order: 10 },
      { id: "g2", order: 30 },
    ],
    [
      { w: "a1", ru: "x" },
      { w: "a2", ru: "x", group: "g2" },
      { w: "a3", ru: "x" },
    ],
  );
  const b = mk(
    "b",
    [{ id: "g", order: 10 }],
    [
      { w: "b1", ru: "x" },
      { w: "b2", ru: "x" },
      { w: "b3", ru: "x" },
    ],
  );
  const c = mk("c", undefined, [{ w: "c1", ru: "x" }]); // default order 100
  const ids = (rows) => rows.map((r) => r.uid);
  assert.deepEqual(ids(SE.orderedWords([a, b, c])), ["a:a1", "b:b1", "b:b2", "a:a3", "b:b3", "a:a2", "c:c1"]);
  assert.deepEqual(
    ids(SE.orderedWords([b, a, c])),
    ["b:b1", "a:a1", "b:b2", "b:b3", "a:a3", "a:a2", "c:c1"],
    "equal order and position: the set earlier in the list first",
  );
  const on = (set, group) => !(set === "a" && group === "g1") && set !== "c";
  assert.deepEqual(ids(SE.orderedWords([a, b, c], on)), ["b:b1", "b:b2", "b:b3", "a:a2"]);
  const row = SE.orderedWords([a])[0];
  assert.deepEqual([row.set.id, row.word.id, row.group.id], ["a", "a1", "g1"]);
});

test("set and group switches: absent means the set's default; only switched-off groups are stored", () => {
  const settings = { sets: { x: false, y: true }, groupsOff: { "y:g2": true } };
  assert.equal(SE.setOn(settings, "x", true), false);
  assert.equal(SE.setOn(settings, "y", false), true);
  assert.equal(SE.setOn(settings, "z", false), false);
  assert.equal(SE.setOn(settings, "z"), true, "an added set is on");
  assert.equal(SE.setOn({}, "z", true), true);
  assert.equal(SE.groupOn(settings, "y", "g2"), false);
  assert.equal(SE.groupOn(settings, "y", "g3"), true, "a new group is on");
  assert.equal(SE.groupOn({}, "y", "g2"), true);
});

test("what changed between two versions of a set", () => {
  const v1 = SE.checkSet(sample()).set;
  assert.equal(SE.diffSets(v1, SE.checkSet(sample()).set).same, true, "no changes");
  const f = sample();
  f.groups.push({ id: "woche-03", title: "Woche 3", order: 3 });
  f.words.push({ group: "woche-03", w: "Urlaub", ru: "отпуск" }, { group: "woche-03", w: "Reise", ru: "поездка" });
  f.words[1].ru = "арендовать";
  f.words.splice(3, 1);
  const d = SE.diffSets(v1, SE.checkSet(f).set);
  assert.deepEqual([d.added, d.removed, d.changed, d.groupsAdded, d.groupsRemoved, d.same], [2, 1, 1, 1, 0, false]);
  const g = sample();
  g.groups[1].order = 0;
  const d2 = SE.diffSets(v1, SE.checkSet(g).set);
  assert.deepEqual([d2.same, d2.other, d2.added], [false, true, 0], "a new order number is a change");
  assert.equal(SE.diffSets(null, v1).added, 7, "a new set: every word is new");
});

test("set links: GitHub file pages become raw addresses, relative addresses resolve against the page", () => {
  const page = "http://192.168.1.20:8788/deu-trainer/?debug#sets";
  const cases = [
    [
      "https://github.com/anna/woerter/blob/main/sets/kurs.json",
      "https://raw.githubusercontent.com/anna/woerter/main/sets/kurs.json",
    ],
    [
      "github.com/anna/woerter/blob/v2/kurs.json?plain=1#L3",
      "https://raw.githubusercontent.com/anna/woerter/v2/kurs.json",
    ],
    [
      "https://github.com/anna/woerter/raw/main/kurs.json",
      "https://raw.githubusercontent.com/anna/woerter/main/kurs.json",
    ],
    [
      "https://raw.githubusercontent.com/anna/woerter/main/kurs.json",
      "https://raw.githubusercontent.com/anna/woerter/main/kurs.json",
    ],
    ["  sets/kurs-woche-01.json ", "http://192.168.1.20:8788/deu-trainer/sets/kurs-woche-01.json"],
    ["/deu-trainer/sets/a.json", "http://192.168.1.20:8788/deu-trainer/sets/a.json"],
    ["https://example.org/a.json?v=1#x", "https://example.org/a.json?v=1"],
  ];
  for (const [input, want] of cases) assert.equal(SE.resolveSetUrl(input, page), want, input);
  for (const bad of ["", "   ", "javascript:alert(1)", "ftp://example.org/a.json", "data:application/json,{}"])
    assert.equal(SE.resolveSetUrl(bad, page), null, bad);
  assert.equal(
    SE.linkLabel("https://raw.githubusercontent.com/a/b/main/k.json", "http://x"),
    "raw.githubusercontent.com",
  );
  assert.equal(SE.linkLabel("http://x:1/deu-trainer/sets/k.json", "http://x:1"), "sets/k.json");
});

test("titles: a text, or the interface language, else Russian, else English", () => {
  assert.equal(SE.titleText("Kurs", "en"), "Kurs");
  assert.equal(SE.titleText({ ru: "Курс", en: "Course" }, "en"), "Course");
  assert.equal(SE.titleText({ ru: "Курс" }, "en"), "Курс");
  assert.equal(SE.titleText({ de: "Kurs" }, "en"), "Kurs");
  assert.equal(SE.titleText(null, "en", "id"), "id");
});

test("the built-in sets of the build pass the app's check, keep their word ids and come in order", () => {
  const { index, sets } = BUILT;
  assert.deepEqual(
    index.map((e) => [e.id, e.default, e.file]),
    [
      ["a1-core", true, "a1-core.json"],
      ["a1-extra", false, "a1-extra.json"],
    ],
  );
  for (const [i, set] of sets.entries()) {
    assert.equal(set.words.length, index[i].count);
    assert.equal(set.groups.length, 1);
    assert.ok(
      set.words.every((w) => /^w\d{4}$/.test(w.id)),
      "built-in word ids stay w0001 …",
    );
  }
  assert.deepEqual(
    sets.map((s) => s.groups[0].order),
    [1000, 2000],
  );
  const words = JSON.parse(fs.readFileSync(new URL("../data/words.json", import.meta.url)));
  const core = words.filter((w) => w.set === "a1-core").sort((x, y) => x.rank - y.rank);
  assert.deepEqual(
    sets[0].words.map((w) => w.id),
    core.map((w) => w.id),
    "the words of the first set in rank order",
  );
  const order = SE.orderedWords(sets).map((r) => r.uid);
  assert.equal(order.length, words.length);
  assert.ok(
    order.slice(0, core.length).every((id) => id.startsWith("a1-core:")),
    "core before extra",
  );
});

/* ---------------- stored progress and backups ---------------- */

const readFixture = (name) => JSON.parse(fs.readFileSync(new URL(`fixtures/${name}`, import.meta.url)));

// A localStorage stand-in recording the keys written.
function fakeStorage(entries) {
  const mem = new Map(Object.entries(entries));
  const writes = [];
  globalThis.localStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => writes.push(k) && mem.set(k, String(v)),
    removeItem: (k) => writes.push(k) && mem.delete(k),
  };
  return { mem, writes };
}
let freshStore = 0;
const loadStore = () => import(`../app/js/store.js?fresh=${++freshStore}`);

// Progress in the current shape (tools/fixtures/progress-v2.json) loads, saves and imports unchanged.
test("stored progress loads unchanged, is not rewritten, saves and imports in the same shape", async () => {
  const fx = readFixture("progress-v2.json");
  const { mem, writes } = fakeStorage(fx.localStorage);
  try {
    const store = await loadStore();
    assert.deepEqual(store.S.learn, fx.exported.learn);
    assert.deepEqual(store.S.days, fx.exported.days);
    assert.deepEqual(store.S.settings, fx.exported.settings);
    assert.deepEqual(writes, [], "loading writes nothing");
    store.save("learn", "days", "settings");
    for (const k of ["learn", "days", "settings"])
      assert.equal(mem.get("da1:v2:" + k), fx.localStorage["da1:v2:" + k], `${k} is saved back byte for byte`);
    assert.deepEqual(store.checkBackup(fx.exported, BUILT.builtinSets), []);
    store.resetProgress();
    store.applyBackup(fx.exported);
    assert.deepEqual(
      [store.S.learn, store.S.days, store.S.settings],
      [fx.exported.learn, fx.exported.days, fx.exported.settings],
    );
    const exp = store.exportData(fx.exported.sets, new Date(fx.exported.exported));
    assert.deepEqual(exp, fx.exported, "exported again: the same backup");
  } finally {
    delete globalThis.localStorage;
  }
});

test("first start by content: no progress and no stored choice for the default sets (DESIGN 10.6)", async () => {
  const settings = (o) => ({ "da1:v2:settings": JSON.stringify(o) });
  const learn = (progress) => ({ "da1:v2:learn": JSON.stringify({ tick: 0, last: null, progress }) });
  const cases = [
    ["nothing stored", {}, true],
    ["progress saved while the window was open (app in the background)", learn({}), true],
    ["only the language changed", settings({ lang: "en" }), true],
    ["a choice for another set only", settings({ sets: { "a1-extra": true } }), true],
    ["the window closed: A1 off", settings({ sets: { "a1-core": false } }), false],
    ["the window answered: A1 on", settings({ sets: { "a1-core": true } }), false],
    ["progress", learn({ "a1-core:w0001": word(1) }), false],
    ["progress of an added set", learn({ "kurs:wohnung": word(1) }), false],
  ];
  for (const [what, stored, want] of cases) {
    fakeStorage(stored);
    try {
      assert.equal((await loadStore()).isFirstStart(["a1-core"]), want, what);
    } finally {
      delete globalThis.localStorage;
    }
  }
});

test("preset sets: the owner's lessons set by its fixed link", () => {
  assert.deepEqual(SE.PRESET_SETS, [{ id: "artsiom-a1-lessons", url: SE.LESSONS_URL }]);
  assert.equal(
    SE.LESSONS_URL,
    "https://raw.githubusercontent.com/lezeroq/deu-trainer/main/sets/artsiom-a1-lessons.json",
  );
  assert.equal(SE.presetUrl("artsiom-a1-lessons"), SE.LESSONS_URL);
  assert.equal(SE.presetUrl("a1-core"), null);
  const own = JSON.parse(fs.readFileSync(new URL("../sets/artsiom-a1-lessons.json", import.meta.url)));
  assert.equal(own.id, SE.PRESET_SETS[0].id, "the file at the link is the set of that id");
});

test("data of earlier versions (prefix da1:v1:) is neither read nor touched", async () => {
  const old = { "da1:v1:learn": '{"tick":3,"last":"w0001","progress":{}}', "da1:v1:settings": '{"lang":"en"}' };
  const { mem, writes } = fakeStorage(old);
  try {
    const store = await loadStore();
    assert.deepEqual(store.S.learn, { tick: 0, last: null, progress: {} });
    assert.equal(store.S.settings.lang, "ru");
    store.save("learn", "settings", "days");
    assert.ok(writes.every((k) => k.startsWith("da1:v2:")));
    assert.equal(mem.get("da1:v1:learn"), old["da1:v1:learn"]);
  } finally {
    delete globalThis.localStorage;
  }
});

// A learner's backup (tools/fixtures/backup-v2.json, synthetic: 60 words of the built-in sets, verbs on their
// forms path among them) imports with every state unchanged, also when it was made under another app name.
const learnerBackup = () => readFixture("backup-v2.json");

test("a learner's backup imports: 60 words with the same states under <set>:<id>, tick, last, days, settings", async () => {
  const fx = learnerBackup();
  const { mem } = fakeStorage({});
  try {
    const store = await loadStore();
    assert.deepEqual(store.checkBackup(fx, BUILT.builtinSets), []);
    store.applyBackup(fx);
    const learn = JSON.parse(mem.get("da1:v2:learn"));
    assert.equal(Object.keys(learn.progress).length, 60);
    for (const [key, state] of Object.entries(fx.learn.progress))
      assert.equal(JSON.stringify(learn.progress[key]), JSON.stringify(state), key);
    assert.equal(learn.tick, fx.learn.tick);
    assert.equal(learn.last, fx.learn.last);
    assert.equal(mem.get("da1:v2:days"), JSON.stringify(fx.days));
    assert.equal(mem.get("da1:v2:settings"), JSON.stringify(fx.settings));
    // the engine's next exercise: a word of the enabled sets, with a state
    const on = (set, group) =>
      SE.setOn(fx.settings, set, BUILT.index.find((e) => e.id === set).default) && SE.groupOn(fx.settings, set, group);
    const order = SE.orderedWords(BUILT.sets, on).map((r) => r.uid);
    const enabled = Object.keys(learn.progress).filter((id) => order.includes(id));
    assert.equal(enabled.length, 60, "every stored word is in the learning order");
    // progress on the second built-in set (a1-extra, "A1+") survives: same keys, same states
    const plus = Object.keys(fx.learn.progress).filter((k) => k.startsWith("a1-extra:"));
    assert.equal(plus.length, 12);
    for (const k of plus) {
      assert.equal(JSON.stringify(learn.progress[k]), JSON.stringify(fx.learn.progress[k]), k);
      const [set, wid] = k.split(":");
      assert.ok(
        BUILT.sets.find((x) => x.id === set).words.some((w) => w.id === wid),
        `${k} is a word of the built set`,
      );
    }
    const st = structuredClone(learn);
    const pick = E.next(st, { order, today: "2026-11-25", rng: E.seeded(5) });
    assert.ok(!pick.done && order.includes(pick.id) && st.progress[pick.id], `next exercise ${pick.id}`);
  } finally {
    delete globalThis.localStorage;
  }
});

test("a backup made under the app's earlier name imports; one without an app name does not", async () => {
  const { mem } = fakeStorage({});
  try {
    const store = await loadStore();
    const older = { ...learnerBackup(), app: "an-earlier-name" };
    assert.deepEqual(store.checkBackup(older, BUILT.builtinSets), []);
    store.applyBackup(older);
    assert.equal(Object.keys(JSON.parse(mem.get("da1:v2:learn")).progress).length, 60);
    for (const app of [undefined, 7, "", "Not An Id"])
      assert.ok(store.checkBackup({ ...learnerBackup(), app }, BUILT.builtinSets).length > 0, `app ${app}`);
    assert.equal(store.exportData([], new Date(0)).app, store.APP_ID, "an export carries the current name");
  } finally {
    delete globalThis.localStorage;
  }
});

/* ---------------- progress from before the published version (legacy.js) ---------------- */

// tools/fixtures/backup-legacy.json: synthetic progress of the version before built-in verbs had forms and before
// 60 words moved from a1-extra to a1-core, exported under another app name.
const legacyBackup = () => readFixture("backup-legacy.json");
const formsReview = (e) => ({ ...e, s: E.FORMS_REVIEW, p: 0, f: 0 });
function expectedLegacy() {
  const p = legacyBackup().learn.progress;
  return {
    "a1-core:w0003": formsReview(p["a1-core:w0003"]),
    "a1-core:w0026": formsReview(p["a1-core:w0026"]),
    "a1-core:w0023": p["a1-core:w0023"],
    "a1-core:w0002": p["a1-core:w0002"],
    "a1-core:w1544": p["a1-extra:w1544"],
    "a1-core:w0451": p["a1-extra:w0451"],
    "a1-core:w0764": formsReview(p["a1-extra:w0764"]),
    "a1-extra:w0975": formsReview(p["a1-extra:w0975"]),
    "a1-extra:w1292": p["a1-extra:w1292"],
  };
}

test("legacy A: a built-in verb at step 5 (learned or in review) moves to the review step of its forms path", () => {
  const { learn } = L.convertLegacy(legacyBackup().learn);
  const want = expectedLegacy();
  for (const k of ["a1-core:w0003", "a1-core:w0026", "a1-extra:w0975", "a1-core:w0764"])
    assert.deepEqual(learn.progress[k], want[k], k);
  const sein = learn.progress["a1-core:w0003"];
  assert.equal(E.formsNeed(sein), 1, "a learned verb needs one right sentence at its review");
  assert.equal(E.formsNeed(learn.progress["a1-core:w0026"]), E.FORMS_NEED, "an unlearned one too");
  assert.deepEqual(learn.progress["a1-core:w0023"], want["a1-core:w0023"], "steps 0–4 stay");
  assert.deepEqual(learn.progress["a1-core:w0002"], want["a1-core:w0002"], "a word without forms stays");
});

test("legacy B: progress of a word moved to a1-core follows it; the further state wins; last follows", () => {
  const { learn, changed } = L.convertLegacy(legacyBackup().learn);
  assert.deepEqual(learn.progress, expectedLegacy());
  assert.equal(learn.last, "a1-core:w1544");
  assert.equal(learn.tick, 400);
  assert.ok(changed > 0);
  assert.equal(L.convertLegacy(learn).changed, 0, "converting twice changes nothing");
  for (const id of L.MOVED_TO_CORE) assert.equal(BUILT.lookup.get(id), "a1-core", `${id} is in a1-core`);
  for (const id of L.FORMS_VERBS) {
    const set = BUILT.sets.find((s) => s.id === BUILT.lookup.get(id));
    assert.ok(set.words.find((w) => w.id === id).conj, `${id} is a built-in verb with forms`);
  }
  assert.equal(L.MOVED_TO_CORE.size, 60);
});

test("legacy: a backup under another app name is converted on import (A and B)", async () => {
  const { mem } = fakeStorage({});
  try {
    const store = await loadStore();
    const fx = legacyBackup();
    assert.deepEqual(store.checkBackup(fx, BUILT.builtinSets), []);
    store.applyBackup(fx);
    const learn = JSON.parse(mem.get("da1:v2:learn"));
    assert.deepEqual(learn.progress, expectedLegacy());
    assert.equal(learn.last, "a1-core:w1544");
    assert.equal(mem.get("da1:v2:days"), JSON.stringify(fx.days));
  } finally {
    delete globalThis.localStorage;
  }
});

test("legacy: a backup exported by this version passes through unchanged", async () => {
  const { mem } = fakeStorage({});
  try {
    const store = await loadStore();
    store.applyBackup(legacyBackup());
    const exported = JSON.parse(JSON.stringify(store.exportData([], new Date(0))));
    assert.equal(exported.app, store.APP_ID);
    store.resetProgress();
    store.applyBackup(exported);
    assert.equal(mem.get("da1:v2:learn"), JSON.stringify(exported.learn), "the second import changes nothing");
    const fx = learnerBackup();
    store.applyBackup(fx);
    assert.equal(mem.get("da1:v2:learn"), JSON.stringify(fx.learn));
  } finally {
    delete globalThis.localStorage;
  }
});

/* ---------------- backup check ---------------- */

const BUILTIN = ["a1-core", "a1-extra"];
function backup() {
  return {
    app: "deu-trainer",
    format: 2,
    exported: "2026-03-27T08:00:00.000Z",
    settings: {
      ...DEFAULT_SETTINGS,
      lang: "en",
      sets: { "a1-extra": true, "kurs-herbst": false },
      groupsOff: { "kurs-herbst:woche-02": true },
    },
    learn: {
      tick: 12,
      last: "kurs-herbst:wohnung",
      progress: {
        "a1-core:w0001": word(5, { iv: 1, due: "2026-03-28", n: 9, w: 2 }),
        "kurs-herbst:wohnung": word(2),
        "gone:x": word(1),
      },
    },
    days: { [TODAY]: { ms: 60000, ex: 12, ok: 10, new: 2, learned: 1, reviewed: 0 } },
    sets: [
      {
        id: "kurs-herbst",
        file: sample(),
        source: { kind: "url", url: "https://raw.githubusercontent.com/a/b/main/k.json" },
      },
    ],
  };
}

test("checkBackup accepts a backup, with the progress of sets that are not there", () => {
  assert.deepEqual(checkBackup(backup(), BUILTIN), []);
  const forms = backup();
  forms.learn.progress["verben-test:sein"] = word(7, { p: 9, f: 2 }); // a forms word at step 7, 9 right answers
  forms.learn.progress["verben-test:fahren"] = word(8, { p: 10 }); // step 8 of the path before (DESIGN 11.2)
  assert.deepEqual(checkBackup(forms, BUILTIN), [], "the wider ranges of a forms word (DESIGN 11.2)");
  const fileSource = backup();
  fileSource.sets[0].source = { kind: "file", name: "kurs.json" };
  assert.deepEqual(checkBackup(fileSource, BUILTIN), []);
  const none = backup();
  none.sets = [];
  assert.deepEqual(checkBackup(none, BUILTIN), []);
  // the review schedule (DESIGN 14.5): st, df and lr optional, rests up to MAX_IV, the target one of three
  const memory = backup();
  memory.learn.progress["a1-core:w0002"] = word(5, { iv: E.MAX_IV, due: "2026-09-23", st: 451.2, df: 10, lr: TODAY });
  memory.learn.progress["a1-core:w0003"] = word(5, { iv: 21, st: 0.001, df: 1, lr: TODAY, n: 5 });
  memory.learn.progress["a1-core:w0004"] = word(4, { st: 3.2, df: 5.5, lr: TODAY, n: 9 }); // dropped: memory kept
  for (const retention of E.TARGETS) {
    memory.settings.retention = retention;
    assert.deepEqual(checkBackup(memory, BUILTIN), [], `retention ${retention}`);
  }
});

test("checkBackup rejects broken backups", () => {
  const breakers = {
    "no app name": (b) => delete b.app,
    "an app name that is no name": (b) => (b.app = "Other App"),
    "format 1": (b) => (b.format = 1),
    "unknown language": (b) => (b.settings.lang = "xx"),
    "unknown theme": (b) => (b.settings.theme = "blue"),
    "set switch as text": (b) => (b.settings.sets["a1-core"] = "on"),
    "bad set id in the switches": (b) => (b.settings.sets.A2 = true),
    "unknown setting": (b) => (b.settings.extra = true),
    "bad group key": (b) => (b.settings.groupsOff["kurs-herbst"] = true),
    "group switched off as false": (b) => (b.settings.groupsOff["kurs-herbst:woche-01"] = false),
    "bare word id": (b) => (b.learn.progress.w0001 = word(1)),
    "bad set id in a key": (b) => (b.learn.progress["Kurs:x"] = word(1)),
    "bare last word": (b) => (b.learn.last = "w0001"),
    "step out of range": (b) => (b.learn.progress["a1-core:w0001"].s = 9),
    "right answers out of range": (b) => (b.learn.progress["a1-core:w0001"].p = 11),
    "interval out of range": (b) => (b.learn.progress["a1-core:w0001"].iv = E.MAX_IV + 1),
    "stability 0": (b) => (b.learn.progress["a1-core:w0001"].st = 0),
    "stability as text": (b) => (b.learn.progress["a1-core:w0001"].st = "3"),
    "difficulty below 1": (b) => (b.learn.progress["a1-core:w0001"].df = 0.5),
    "difficulty above 10": (b) => (b.learn.progress["a1-core:w0001"].df = 10.5),
    "bad day of the last review": (b) => (b.learn.progress["a1-core:w0001"].lr = "2026-3-1"),
    "unknown retention": (b) => (b.settings.retention = 0.8),
    "retention as text": (b) => (b.settings.retention = "0.95"),
    "bad due day": (b) => (b.learn.progress["a1-core:w0001"].due = "tomorrow"),
    "missing field": (b) => delete b.learn.progress["kurs-herbst:wohnung"].clean,
    "extra field": (b) => (b.learn.progress["kurs-herbst:wohnung"].x = 1),
    "more wrong than answers": (b) => (b.learn.progress["a1-core:w0001"].w = 99),
    "tick as text": (b) => (b.learn.tick = "12"),
    "bad day key": (b) => (b.days.yesterday = b.days[TODAY]),
    "more correct than exercises": (b) => (b.days[TODAY].ok = 99),
    "no days": (b) => delete b.days,
    "unknown key": (b) => (b.extra = 1),
    "no sets": (b) => delete b.sets,
    "a built-in set among the added ones": (b) => (b.sets[0].id = b.sets[0].file.id = "a1-core"),
    "the same set twice": (b) => b.sets.push(b.sets[0]),
    "id other than the file's": (b) => (b.sets[0].id = "other"),
    "a set file that fails the check": (b) => delete b.sets[0].file.words,
    "bad source": (b) => (b.sets[0].source = { kind: "url", url: "javascript:x" }),
    "extra field in a set": (b) => (b.sets[0].added = 1),
  };
  for (const [name, breakIt] of Object.entries(breakers)) {
    const b = backup();
    breakIt(b);
    assert.notDeepEqual(checkBackup(b, BUILTIN), [], name);
  }
  assert.deepEqual(checkBackup(null, BUILTIN), ["not a JSON object"]);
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

/* ---------------- verbs with forms (DESIGN 11) ---------------- */

const formsSet = () => readFixture("forms-set.json");
const conjOf = (...f) => Object.fromEntries(F.SLOTS.map((s, i) => [s, f[i]]).filter(([, v]) => v));
// A form as text: [differs], ·ending, _x where the regular form has the letters x more.
const showParts = (parts) =>
  parts
    .map((p) => (p.k === "irr" ? `[${p.t}]` : p.k === "end" ? `·${p.t}` : p.k === "miss" ? `_${p.m}` : p.t))
    .join("");
const table = (w, ...f) => {
  const tb = F.formsTable({ w, conj: conjOf(...f) });
  return [tb.regular, tb.rows.map((r) => showParts(r.parts)).join("  ")];
};

test("table of forms: endings apart, what differs from the regular pattern marked, regular verbs noted", () => {
  const cases = {
    sein: [["bin", "bist", "ist", "sind", "seid"], false, "[bin]  [bi]·st  [is]·t  s[ind]  sei[d]"],
    haben: [["habe", "hast", "hat", "haben", "habt"], false, "hab·e  ha_b·st  ha_b·t  hab·en  hab·t"],
    arbeiten: [
      ["arbeite", "arbeitest", "arbeitet", "arbeiten", "arbeitet"],
      true,
      "arbeit·e  arbeit·est  arbeit·et  arbeit·en  arbeit·et",
    ],
    heißen: [["heiße", "heißt", "heißt", "heißen", "heißt"], true, "heiß·e  heiß·t  heiß·t  heiß·en  heiß·t"],
    fahren: [["fahre", "fährst", "fährt", "fahren", "fahrt"], false, "fahr·e  f[ä]hr·st  f[ä]hr·t  fahr·en  fahr·t"],
    nehmen: [["nehme", "nimmst", "nimmt", "nehmen", "nehmt"], false, "nehm·e  n[im]m·st  n[im]m·t  nehm·en  nehm·t"],
    wissen: [["weiß", "weißt", "weiß", "wissen", "wisst"], false, "w[eiß]_e  w[eiß]·t  w[eiß]_t  wiss·en  wiss·t"],
    können: [["kann", "kannst", "kann", "können", "könnt"], false, "k[a]nn_e  k[a]nn·st  k[a]nn_t  könn·en  könn·t"],
    möchten: [
      ["möchte", "möchtest", "möchte", "möchten", "möchtet"],
      false,
      "möcht·e  möcht·est  möchte_t  möcht·en  möcht·et",
    ],
    aufstehen: [
      ["stehe auf", "stehst auf", "steht auf", "stehen auf", "steht auf"],
      true,
      "steh·e auf  steh·st auf  steh·t auf  steh·en auf  steh·t auf",
    ],
    fernsehen: [
      ["sehe fern", "siehst fern", "sieht fern", "sehen fern", "seht fern"],
      false,
      "seh·e fern  s[i]eh·st fern  s[i]eh·t fern  seh·en fern  seh·t fern",
    ],
    einladen: [
      ["lade ein", "lädst ein", "lädt ein", "laden ein", "ladet ein"],
      false,
      "lad·e ein  l[ä]d·st ein  l[ä]d·t ein  lad·en ein  lad·et ein",
    ],
    tun: [["tue", "tust", "tut", "tun", "tut"], true, "tu·e  tu·st  tu·t  tu·n  tu·t"],
    werden: [["werde", "wirst", "wird", "werden", "werdet"], false, "werd·e  w[ir]·st  w[i]rd_t  werd·en  werd·et"],
    wehtun: [
      ["tue weh", "tust weh", "tut weh", "tun weh", "tut weh"],
      true,
      "tu·e weh  tu·st weh  tu·t weh  tu·n weh  tu·t weh",
    ],
    öffnen: [["öffne", "öffnest", "öffnet", "öffnen", "öffnet"], true, "öffn·e  öffn·est  öffn·et  öffn·en  öffn·et"],
    essen: [["esse", "isst", "isst", "essen", "esst"], false, "ess·e  [i]ss·t  [i]ss·t  ess·en  ess·t"],
    halten: [["halte", "hältst", "hält", "halten", "haltet"], false, "halt·e  h[ä]lt·st  h[ä]lt_t  halt·en  halt·et"],
  };
  for (const [w, [forms, regular, shown]] of Object.entries(cases))
    assert.deepEqual(table(w, ...forms), [regular, shown], w);
  // fewer slots, in slot order whatever the order in the file
  const two = F.formsTable({ w: "möchten", conj: { er: "möchte", ich: "möchte" } });
  assert.deepEqual(
    two.rows.map((r) => [r.slot, r.label]),
    [
      ["ich", "ich"],
      ["er", "er/sie/es"],
    ],
  );
  assert.equal(F.SLOT_LABEL.wir, "wir / sie / Sie");
});

test("table of forms: the letters the regular form would have where a form has fewer", () => {
  const missingOf = (w, ...f) =>
    F.formsTable({ w, conj: conjOf(...f) }).rows.map((r) =>
      r.parts
        .filter((p) => p.k === "miss")
        .map((p) => p.m)
        .join(),
    );
  assert.deepEqual(missingOf("haben", "habe", "hast", "hat", "haben", "habt"), ["", "b", "b", "", ""]);
  assert.deepEqual(missingOf("können", "kann", "kannst", "kann", "können", "könnt"), ["e", "", "t", "", ""]);
  // er wird against werd-e-t: the missing ending is -t (the linking -e- is not shown), with the changed vowel
  assert.deepEqual(missingOf("werden", "werde", "wirst", "wird", "werden", "werdet"), ["", "", "t", "", ""]);
  const wird = F.formsTable({ w: "werden", conj: conjOf("werde", "wirst", "wird", "werden", "werdet") }).rows[2];
  assert.deepEqual(
    wird.parts.map((p) => [p.t, p.k ?? "", p.m ?? ""]),
    [
      ["w", "", ""],
      ["i", "irr", ""],
      ["rd", "", ""],
      ["", "miss", "t"],
    ],
  );
  assert.equal(wird.parts.map((p) => p.t).join(""), "wird", "the parts spell the form: the mark takes no letters");
});

test("table of forms: a verb whose every form is irregular is shown plain; one regular form keeps the marks", () => {
  const plain = (w, ...f) => F.formsTable({ w, conj: conjOf(...f) }).plain;
  assert.equal(plain("sein", "bin", "bist", "ist", "sind", "seid"), true);
  assert.equal(plain("haben", "habe", "hast", "hat", "haben", "habt"), false);
  assert.equal(plain("wissen", "weiß", "weißt", "weiß", "wissen", "wisst"), false);
  assert.equal(plain("können", "kann", "kannst", "kann", "können", "könnt"), false);
  assert.equal(plain("werden", "werde", "wirst", "wird", "werden", "werdet"), false);
  assert.equal(plain("arbeiten", "arbeite", "arbeitest", "arbeitet", "arbeiten", "arbeitet"), false);
  const sein = F.formsTable({ w: "sein", conj: conjOf("bin", "bist", "ist", "sind", "seid") });
  assert.deepEqual(F.irregularSlots({ w: "sein", conj: conjOf("bin", "bist", "ist", "sind", "seid") }).length, 5);
  assert.deepEqual(
    sein.rows.map((r) => r.parts.map((p) => p.t).join("")),
    ["bin", "bist", "ist", "sind", "seid"],
    "the parts still spell the forms",
  );
});

test("regular pattern: stem without -en/-n and the separable prefix, -e- after t/d, -t after s/ß/z/x", () => {
  const forms = (w, conj = { ich: "x", du: "y" }) => F.regularForms(w, conj).forms;
  assert.deepEqual(Object.values(forms("lernen")), ["lerne", "lernst", "lernt", "lernen", "lernt"]);
  assert.deepEqual(Object.values(forms("arbeiten")), ["arbeite", "arbeitest", "arbeitet", "arbeiten", "arbeitet"]);
  assert.deepEqual(Object.values(forms("rechnen")), ["rechne", "rechnest", "rechnet", "rechnen", "rechnet"]);
  assert.deepEqual(Object.values(forms("tanzen")), ["tanze", "tanzt", "tanzt", "tanzen", "tanzt"]);
  assert.deepEqual(Object.values(forms("wohnen")), ["wohne", "wohnst", "wohnt", "wohnen", "wohnt"]);
  const r = F.regularForms("aufstehen", { ich: "stehe auf", du: "stehst auf" });
  assert.deepEqual([r.prefix, r.base, r.stem, r.forms.ihr], ["auf", "stehen", "steh", "steht auf"]);
  assert.equal(F.separablePrefix({ du: "siehst fern", ich: "sehe fern" }), "fern");
  assert.equal(F.separablePrefix({ ich: "bin", du: "bist" }), "");
});

test("slots of an example: the marks joined by a space spell a slot's form; shared forms count for each", () => {
  const conj = formsSet().words[2].conj; // aufstehen
  assert.deepEqual(F.exampleSlots("Ich [[stehe]] um sieben Uhr [[auf]].", conj), ["ich"]);
  assert.deepEqual(F.exampleSlots("[[Steht]] ihr früh [[auf]]?", conj), ["er", "ihr"]);
  assert.deepEqual(F.exampleSlots("Ich will früh [[aufstehen]].", conj), [], "an infinitive: shown only");
  assert.deepEqual(F.exampleSlots("Ich [[stehe]] früh.", conj), [], "one part of a separable form is not a form");
  assert.deepEqual(F.exampleSlots("Kein Wort markiert.", conj), []);
  const sein = formsSet().words[0].conj;
  assert.deepEqual(F.exampleSlots("[[Bist]] du zu Hause?", sein), ["du"]);
});

test("forms choice: the distinct forms and the infinitive, shuffled, at least three", () => {
  const sein = formsSet().words[0];
  const opts = F.formOptions(sein, E.seeded(3));
  assert.deepEqual([...opts].sort(), ["bin", "bist", "ist", "seid", "sein", "sind"]);
  const auf = formsSet().words[2];
  assert.deepEqual([...F.formOptions(auf, E.seeded(1))].sort(), [
    "aufstehen",
    "stehe auf",
    "stehen auf",
    "stehst auf",
    "steht auf",
  ]);
  const few = F.formOptions({ w: "möchten", conj: { ich: "möchte", er: "möchte" }, forms: [] }, E.seeded(2));
  assert.ok(few.length >= F.MIN_OPTIONS && few.includes("möchte") && few.includes("möchten"), few.join());
  const orders = new Set([1, 2, 3, 4, 5].map((n) => F.formOptions(sein, E.seeded(n)).join()));
  assert.ok(orders.size > 1, "shuffled");
});

test("step 8 sentences: slots rotate with right answers, sentences rotate within a slot, a mistake asks the slot again", () => {
  const sein = formsSet().words[0];
  const sentences = sein.ex.map((e) => e[0]);
  const { slots, bySlot } = F.formSentences(sentences, sein.conj, 7);
  assert.deepEqual([...slots].sort(), [...F.SLOTS].sort(), "every slot has a sentence");
  assert.ok(!Object.values(bySlot).flat().includes(6), "the infinitive sentence is never asked");
  // ten right answers in a row from any start cover every slot
  for (const start of [0, 3, 11]) {
    const seen = new Set();
    for (let r = start; r < start + 10; r++)
      seen.add(F.pickFormSentence(sentences, sein.conj, { right: r, seed: 7 }).slot);
    assert.equal(seen.size, F.SLOTS.length, `from ${start}`);
  }
  // a slot's sentences come round in turn: "er" has two, so the same one only every second time
  const er = [];
  for (let r = 0; r < 20; r++) {
    const p = F.pickFormSentence(sentences, sein.conj, { right: r, seed: 7 });
    if (p.slot === "er") er.push(p.idx);
  }
  assert.deepEqual(er.slice(0, 2).sort(), [2, 5]);
  assert.deepEqual(er.slice(2, 4), er.slice(0, 2), "after both, again in the same order");
  // a wrong answer: the same slot, the next sentence of it
  const first = F.pickFormSentence(sentences, sein.conj, { right: 4, seed: 7 });
  const again = F.pickFormSentence(sentences, sein.conj, { right: 4, mistakes: 1, seed: 7 });
  assert.equal(again.slot, first.slot);
  if (bySlot[first.slot].length > 1) assert.notEqual(again.idx, first.idx);
  // never the sentence shown last when there is another
  const avoid = F.pickFormSentence(sentences, sein.conj, { right: 4, seed: 7, avoid: first.idx });
  assert.notEqual(avoid.idx, first.idx);
  assert.equal(F.pickFormSentence(["Ich will [[sein]]."], sein.conj), null, "no sentence spells a form");
  // a form two slots share goes to the slot with fewer sentences, so each keeps one
  const auf = formsSet().words[2];
  const s2 = F.formSentences(
    auf.ex.map((e) => e[0]),
    auf.conj,
  );
  assert.deepEqual(Object.fromEntries(Object.entries(s2.bySlot).map(([k, v]) => [k, v.length])), {
    ich: 1,
    du: 1,
    er: 1,
    wir: 1,
    ihr: 1,
  });
});

test("tapping a word: tokens of a sentence, the lookup over forms, conj, plurals and adjective endings", () => {
  const toks = F.sentenceTokens("Ich [[stehe]] um sieben Uhr [[auf]]. Kommst du?");
  assert.deepEqual(
    toks.filter((x) => x.word).map((x) => [x.word, x.mark, x.start, x.part]),
    [
      ["Ich", false, true, 0],
      ["stehe", true, false, 1],
      ["um", false, false, 2],
      ["sieben", false, false, 2],
      ["Uhr", false, false, 2],
      ["auf", true, false, 3],
      ["Kommst", false, true, 4],
      ["du", false, false, 4],
    ],
  );
  assert.equal(
    toks.map((x) => x.word ?? x.text).join(""),
    "Ich stehe um sieben Uhr auf. Kommst du?",
    "nothing of the text is lost",
  );
  const words = [
    { id: "s:aufstehen", w: "aufstehen", forms: ["aufgestanden"], conj: { ich: "stehe auf", du: "stehst auf" } },
    { id: "s:kommen", w: "kommen", forms: ["kommst", "kommt"] },
    { id: "s:haus", w: "Haus", pl: "Häuser", pos: "noun" },
    { id: "s:schoen", w: "schön", pos: "adjective" },
    { id: "s:leise", w: "leise", pos: "adj / adv / pronoun / prep / other" },
    { id: "s:essen", w: "essen", forms: ["isst"] },
    { id: "s:Essen", w: "Essen", pos: "noun" },
    { id: "x:kommen", w: "kommen", forms: ["kommst"] },
    { id: "s:zuhause", w: "zu Hause", pos: "phrase" },
    { id: "s:hause", w: "Hause" },
  ];
  const map = F.buildLookup(words);
  const find = (t, o) => F.lookupWord(map, t, o);
  assert.deepEqual(find("stehe"), ["s:aufstehen"], "the verb part of a separable form");
  assert.deepEqual(find("Häuser"), ["s:haus"]);
  assert.deepEqual(find("schönen"), ["s:schoen"]);
  assert.deepEqual(find("leisen"), ["s:leise"], "leise + n, not leisee");
  assert.deepEqual(find("Kommst"), [], "a capital letter inside a sentence: no match");
  assert.deepEqual(find("Kommst", { start: true }), ["s:kommen", "x:kommen"], "at the start: any case");
  assert.deepEqual(find("essen"), ["s:essen"], "verb and noun told apart by case");
  assert.deepEqual(find("Essen", { start: true }), ["s:Essen", "s:essen"]);
  assert.deepEqual(find("kommst", { own: "x:kommen" }), ["x:kommen", "s:kommen"], "the sentence's word first");
  assert.deepEqual(
    find("kommst", { preferred: (id) => id.startsWith("x:") }),
    ["x:kommen", "s:kommen"],
    "then the enabled sets",
  );
  assert.deepEqual(find("auf", { mark: true, own: "s:aufstehen" }), ["s:aufstehen"], "a marked part: the word itself");
  assert.deepEqual(find("Wort"), []);
  assert.deepEqual(find("Hause"), ["s:hause", "s:zuhause"], "a word of a phrase, after the word itself");
  assert.deepEqual(find("zu"), [], "short words of a phrase are not looked up");
  // a typed answer that is another word of the sets (a gap that fits several verbs): any case, the first word
  assert.deepEqual(F.otherWords(map, "Kommst", "s:aufstehen"), ["s:kommen", "x:kommen"]);
  assert.deepEqual(F.otherWords(map, "stehe auf", "s:aufstehen"), [], "the asked word itself is left out");
  assert.deepEqual(F.otherWords(map, "haus", "s:x"), ["s:haus"], "a noun typed in small letters");
  assert.deepEqual(F.otherWords(map, "blabla", "s:x"), []);
  assert.deepEqual(F.otherWords(map, "  ", "s:x"), []);
});

test("set files: conj is checked and kept in slot order; examples that spell no form are a warning", () => {
  const res = SE.checkSet(formsSet());
  assert.deepEqual(res.problems, []);
  assert.deepEqual(res.warnings, [{ code: "conjExamples", n: 1, word: "sein", count: 1, total: 7 }]);
  const sein = res.set.words[0];
  assert.deepEqual(sein.conj, { ich: "bin", du: "bist", er: "ist", wir: "sind", ihr: "seid" });
  const one = (conj) => SE.checkSet({ format: 1, id: "k", title: "T", words: [{ w: "sein", ru: "быть", conj }] });
  assert.deepEqual(one({ du: " siehst   fern ", ich: "sehe fern" }).set.words[0].conj, {
    ich: "sehe fern",
    du: "siehst fern",
  });
  assert.deepEqual(codes(one({ ich: "bin" })), ["wordConj"], "at least two slots");
  assert.deepEqual(codes(one(["bin", "bist"])), ["wordConj"]);
  assert.deepEqual(codes(one({ ich: "bin", du: 3 })), ["wordConj"]);
  assert.deepEqual(codes(one({ ich: "bin", sie: "ist" })), ["wordConjSlot"]);
  assert.equal(one(null).set.words[0].conj, undefined, "null: no forms");
  assert.equal(SE.checkSet(sample()).set.words[0].conj, undefined, "a word without conj has none");
  assert.ok(!SE.diffSets(res.set, res.set).changed);
  const changed = structuredClone(formsSet());
  changed.words[0].conj.ihr = "seiet";
  assert.equal(SE.diffSets(res.set, SE.checkSet(changed).set).changed, 1, "a changed form is a changed word");
});

// A forms word in an engine state: track() says which ids are forms words ("v": irregular forms, "r": all regular).
const FCTX = (extra = {}) => ({
  today: TODAY,
  rng: E.seeded(1),
  track: (id) => (id.startsWith("v") ? "forms" : id.startsWith("r") ? "formsRegular" : "word"),
  ...extra,
});

test("irregular slots: the persons whose form differs from the regular pattern", () => {
  const ws = Object.fromEntries(formsSet().words.map((w) => [w.id, w]));
  assert.deepEqual(F.irregularSlots(ws.sein), ["ich", "du", "er", "wir", "ihr"]);
  assert.deepEqual(F.irregularSlots(ws.fahren), ["du", "er"]);
  assert.deepEqual(F.irregularSlots(ws.arbeiten), []);
  assert.deepEqual(F.irregularSlots(ws.aufstehen), []);
  assert.deepEqual(F.irregularSlots({ w: "Haus", ru: "дом" }), [], "no conj, no forms");
});

// A verb for the vowel-change tests: infinitive and the five forms ich, du, er, wir, ihr.
const verb = (w, ...f) => ({ w, conj: conjOf(...f) });
const vc = (w, ...f) => {
  const v = F.vowelChange(verb(w, ...f));
  return v && `${v.pattern}${v.deviates ? " +" : ""} ${v.drill.join("+")}`;
};

test("vowel-change verbs: e → i, e → ie, a → ä, au → äu in du and er, the rest regular", () => {
  assert.equal(vc("sprechen", "spreche", "sprichst", "spricht", "sprechen", "sprecht"), "e → i du");
  assert.equal(vc("geben", "gebe", "gibst", "gibt", "geben", "gebt"), "e → i du");
  assert.equal(vc("lesen", "lese", "liest", "liest", "lesen", "lest"), "e → ie du", "s-stem: du liest");
  assert.equal(vc("essen", "esse", "isst", "isst", "essen", "esst"), "e → i du", "the stem begins with the vowel");
  assert.equal(vc("vergessen", "vergesse", "vergisst", "vergisst", "vergessen", "vergesst"), "e → i du");
  assert.equal(vc("empfehlen", "empfehle", "empfiehlst", "empfiehlt", "empfehlen", "empfehlt"), "e → ie du");
  assert.equal(vc("fahren", "fahre", "fährst", "fährt", "fahren", "fahrt"), "a → ä du");
  assert.equal(vc("gefallen", "gefalle", "gefällst", "gefällt", "gefallen", "gefallt"), "a → ä du");
  assert.equal(vc("laufen", "laufe", "läufst", "läuft", "laufen", "lauft"), "au → äu du");
  // separable: the base verb's stem changes
  assert.equal(vc("fernsehen", "sehe fern", "siehst fern", "sieht fern", "sehen fern", "seht fern"), "e → ie du");
  assert.equal(vc("abfahren", "fahre ab", "fährst ab", "fährt ab", "fahren ab", "fahrt ab"), "a → ä du");
  // the rule plus one more difference: nimmst (consonant), lädt (no -e-); er drilled only when it does not
  // follow from du by the regular endings
  assert.equal(vc("nehmen", "nehme", "nimmst", "nimmt", "nehmen", "nehmt"), "e → i + du");
  assert.equal(vc("einladen", "lade ein", "lädst ein", "lädt ein", "laden ein", "ladet ein"), "a → ä + du+er");
  assert.deepEqual(F.vowelChange(verb("nehmen", "nehme", "nimmst", "nimmt", "nehmen", "nehmt")).rows, ["du", "er"]);
  assert.deepEqual(F.vowelChange(verb("fahren", "fahre", "fährst", "fährt", "fahren", "fahrt")).rows, []);
  // not a vowel change
  const no = {
    sein: ["bin", "bist", "ist", "sind", "seid"],
    haben: ["habe", "hast", "hat", "haben", "habt"],
    werden: ["werde", "wirst", "wird", "werden", "werdet"],
    können: ["kann", "kannst", "kann", "können", "könnt"],
    wollen: ["will", "willst", "will", "wollen", "wollt"],
    mögen: ["mag", "magst", "mag", "mögen", "mögt"],
    möchten: ["möchte", "möchtest", "möchte", "möchten", "möchtet"],
    wissen: ["weiß", "weißt", "weiß", "wissen", "wisst"],
    kommen: ["komme", "kommst", "kommt", "kommen", "kommt"],
    arbeiten: ["arbeite", "arbeitest", "arbeitet", "arbeiten", "arbeitet"],
    lesen: ["lese", "lest", "lest", "lesen", "lest"],
  };
  for (const [w, f] of Object.entries(no)) assert.equal(vc(w, ...f), null, w);
  assert.equal(F.vowelChange({ w: "Haus", ru: "дом" }), null);
});

test("persons drilled on levels 1a and 4a: du for a vowel change, du and er when er does not follow", () => {
  const ws = Object.fromEntries(formsSet().words.map((w) => [w.id, w]));
  assert.deepEqual(F.drillSlots(ws.fahren), ["du"]);
  assert.deepEqual(F.drillSlots(ws.zurückfahren), ["du"]);
  assert.deepEqual(F.drillSlots(ws.sein), ["ich", "du", "er", "wir", "ihr"], "no rule: every irregular person");
  assert.deepEqual(F.drillSlots(ws.haben), ["du", "er"]);
  assert.deepEqual(F.drillSlots(ws.arbeiten), [], "a regular verb skips the sittings");
  assert.deepEqual(F.drillSlots(verb("einladen", "lade ein", "lädst ein", "lädt ein", "laden ein", "ladet ein")), [
    "du",
    "er",
  ]);
});

test("the owner's verbs (sets/artsiom-a1-lessons.json): which change their stem vowel", (t) => {
  const file = new URL("../sets/artsiom-a1-lessons.json", import.meta.url);
  if (!fs.existsSync(file)) return t.skip("the set file is not there");
  const set = SE.checkSet(JSON.parse(fs.readFileSync(file, "utf8"))).set;
  const kinds = {};
  for (const w of set.words) {
    const v = F.vowelChange(w);
    const k = v ? v.pattern : F.isRegularVerb(w) ? "regular" : "other";
    (kinds[k] ||= []).push(w.w);
  }
  for (const k of Object.keys(kinds)) kinds[k].sort();
  assert.deepEqual(kinds["e → i"], ["essen", "geben", "helfen", "mitnehmen", "nehmen", "sprechen", "vergessen"]);
  assert.deepEqual(kinds["e → ie"], ["empfehlen", "fernsehen", "lesen", "sehen"]);
  assert.deepEqual(kinds["a → ä"], [
    "abfahren",
    "anfangen",
    "einladen",
    "einschlafen",
    "fahren",
    "gefallen",
    "schlafen",
    "tragen",
    "waschen",
    "zurückfahren",
  ]);
  assert.deepEqual(kinds["au → äu"], ["laufen"]);
  assert.deepEqual(kinds.other, ["haben", "können", "möchten", "mögen", "sein", "werden", "wissen", "wollen"]);
  assert.equal(kinds.regular.length, 23);
});

test("regular verbs: no irregular person, so no table of forms (DESIGN 11.3)", () => {
  const ws = formsSet().words;
  assert.deepEqual(
    ws.filter((w) => F.isRegularVerb(w)).map((w) => w.id),
    ["arbeiten", "aufstehen"],
  );
  assert.equal(F.isRegularVerb({ w: "Haus", ru: "дом" }), false, "a word without forms is no regular verb");
});

test("forms word: the exercise of each step; steps 0–4 go up on a right answer and down after 2 wrong", () => {
  const exs = [0, 1, 2, 3, 4, 5, 6, 7].map((s) => E.exerciseFor(word(s), E.seeded(1), "forms"));
  assert.deepEqual(exs, ["0", "1", "2", "3", "5a", "fc", "ft", "fs"]);
  for (const s of [0, 1, 2, 3, 4]) {
    const st = { tick: 10, last: null, progress: { v1: word(s) } };
    E.answer(st, "v1", exs[s], true, FCTX());
    assert.equal(st.progress.v1.s, s + 1, `step ${s} right`);
    const st2 = { tick: 10, last: null, progress: { v1: word(s) } };
    E.answer(st2, "v1", exs[s], false, FCTX());
    const r = E.answer(st2, "v1", exs[s], false, FCTX());
    assert.equal(st2.progress.v1.s, Math.max(0, s - 1), `step ${s} wrong twice`);
    assert.equal(r.dropped, true);
  }
  // the next() pick gives a forms word its exercise
  const st = { tick: 5, last: null, progress: { v1: word(5, { at: 0 }), w1: word(2, { at: 1 }) } };
  const ctx = { order: ["v1", "w1"], ...FCTX() };
  assert.deepEqual([E.next(st, ctx).ex], ["fc"]);
});

test("a verb without irregular forms: from step 4 straight to the sentences, and back to step 4", () => {
  assert.deepEqual(E.TRACKS.formsRegular.steps, [0, 1, 2, 3, 4, 7]);
  const st = { tick: 0, last: null, progress: { r1: word(4) } };
  const r = E.answer(st, "r1", "5a", true, FCTX());
  assert.deepEqual([r.entered, st.progress.r1.s, st.progress.r1.clean], [true, 7, true]);
  assert.equal(E.exerciseFor(st.progress.r1, E.seeded(1), "formsRegular"), "fs");
  for (let i = 0; i < 3; i++) E.answer(st, "r1", "fs", false, FCTX());
  assert.equal(st.progress.r1.s, 4, "three wrong sentences: back to step 4");
  // the right answers to learn it: 4 (steps 1–4, the card is no answer) + 1 sentence, and the card
  const st2 = { tick: 0, last: null, progress: {} };
  let rights = 0;
  for (let i = 0; i < 30 && !st2.progress.r2?.iv; i++) {
    const e = st2.progress.r2 || E.fresh(0);
    const res = E.answer(st2, "r2", E.exerciseFor(e, E.seeded(1), "formsRegular"), true, FCTX());
    rights++;
    if (res.completed) break;
  }
  assert.equal(rights, 6, "a regular verb: 6 right answers (card included)");
  // fit: a stored step the path does not have falls back to the one before
  const x = word(6, { f: 2 });
  E.fit(x, "formsRegular");
  assert.deepEqual([x.s, x.f], [4, 0]);
});

test("right answers until a verb is learned: regular 6, fahren 8 (a → ä: du only), sein 16", () => {
  const ws = Object.fromEntries(formsSet().words.map((w) => [w.id, w]));
  const rightsToLearn = (w) => {
    const irr = F.drillSlots(w);
    const track = () => (irr.length ? "forms" : "formsRegular");
    const ctx = FCTX({ track });
    const st = { tick: 0, last: null, progress: { x: E.fresh(0) } };
    let rights = 0;
    for (let i = 0; i < 40; i++) {
      const e = st.progress.x;
      const ex = E.exerciseFor(e, E.seeded(1), track());
      if (ex === "fc" || ex === "ft") {
        irr.forEach(() => E.answerSlot(st, "x", true, ctx));
        rights += irr.length;
        E.endSitting(st, "x", true, ctx);
      } else {
        rights++;
        if (E.answer(st, "x", ex, true, ctx).completed) return rights;
      }
    }
    return null;
  };
  assert.deepEqual(
    ["arbeiten", "aufstehen", "fahren", "sein"].map((id) => rightsToLearn(ws[id])),
    [6, 6, 8, 16],
  );
});

test("forms sitting: the irregular persons once; all right passes the step, mistakes add up, the third goes back", () => {
  const st = { tick: 20, last: null, progress: { v1: word(5, { at: 3 }) } };
  const e = () => st.progress.v1;
  // a clean sitting of five questions: five exercises, then one step up
  for (let i = 0; i < 5; i++) assert.deepEqual(E.answerSlot(st, "v1", true, FCTX()).dropped, false);
  assert.equal(st.tick, 25);
  let r = E.endSitting(st, "v1", true, FCTX());
  assert.deepEqual([r.passed, e().s, e().f, e().n], [true, 6, 0, 5]);
  assert.ok(between(e().at, E.GAP_OK, 25));
  // step 6: a sitting with one mistake is repeated later; its mistake stays counted
  E.answerSlot(st, "v1", true, FCTX());
  r = E.answerSlot(st, "v1", false, FCTX());
  assert.deepEqual([r.dropped, e().f, e().w, e().clean], [false, 1, 1, false]);
  E.answerSlot(st, "v1", true, FCTX());
  r = E.endSitting(st, "v1", false, FCTX());
  assert.deepEqual([r.passed, e().s, e().f], [false, 6, 1]);
  assert.ok(between(e().at, E.GAP_BAD, st.tick));
  // the next sitting: two more mistakes; the third of the step moves the word back at once
  E.answerSlot(st, "v1", false, FCTX());
  assert.equal(e().f, 2);
  r = E.answerSlot(st, "v1", false, FCTX());
  assert.deepEqual([r.dropped, e().s, e().f], [true, 5, 0]);
  // three mistakes at step 5: back to step 4
  for (let i = 0; i < 3; i++) r = E.answerSlot(st, "v1", false, FCTX());
  assert.deepEqual([r.dropped, e().s], [true, 4]);
  // passing step 6 enters step 7 with the right answers kept and a clean slate
  const st2 = { tick: 0, last: null, progress: { v1: word(6, { p: 4, clean: false }) } };
  r = E.endSitting(st2, "v1", true, FCTX());
  assert.deepEqual([r.entered, st2.progress.v1.s, st2.progress.v1.p, st2.progress.v1.clean], [true, 7, 1, true]);
  // answer() on a sitting step is a sitting of one question
  const st3 = { tick: 0, last: null, progress: { v1: word(6) } };
  r = E.answer(st3, "v1", "ft", true, FCTX());
  assert.deepEqual([r.entered, st3.progress.v1.s, st3.tick], [true, 7, 1]);
});

test("forms step 7: one right answer makes the word learned; wrong ones before it; three send it to step 6", () => {
  assert.equal(E.FORMS_NEED, 1);
  const st = { tick: 0, last: null, progress: { v1: word(7) } };
  const e = () => st.progress.v1;
  E.answer(st, "v1", "fs", false, FCTX());
  E.answer(st, "v1", "fs", false, FCTX());
  assert.deepEqual([e().s, e().p, e().f, e().clean], [7, 0, 2, false], "two wrong: still at step 7");
  const r = E.answer(st, "v1", "fs", true, FCTX());
  assert.equal(r.completed, "first");
  assert.deepEqual([e().iv, e().due, e().p, e().f, e().s], [1, E.addDays(TODAY, 1), 0, 0, 7]);
  // stored progress of the time of ten sentences (p 1–9 at step 7): fitted, not learned at load, learned by the
  // next right answer
  const old = { tick: 0, last: null, progress: { v1: word(7, { p: 6 }) } };
  E.fit(old.progress.v1, "forms");
  assert.deepEqual([old.progress.v1.p, old.progress.v1.iv, old.progress.v1.due], [1, 0, null], "not learned at load");
  assert.equal(E.answer(old, "v1", "fs", true, FCTX()).completed, "first");
  // three wrong answers: back to step 6, the right answers kept
  const st2 = { tick: 0, last: null, progress: { v1: word(7, { p: 6 }) } };
  for (let i = 0; i < 2; i++) assert.equal(E.answer(st2, "v1", "fs", false, FCTX()).dropped, false);
  const d = E.answer(st2, "v1", "fs", false, FCTX());
  assert.deepEqual([d.dropped, st2.progress.v1.s, st2.progress.v1.p, st2.progress.v1.f], [true, 6, 1, 0]);
});

test("forms word reviews: one sentence; right grows the rest, a mistake is one wrong review, three relearn", () => {
  const st = {
    tick: 50,
    last: null,
    progress: { v1: word(7, { iv: 2, due: TODAY, p: 0 }), w1: word(5, { iv: 2, due: TODAY }) },
  };
  const ctx = { order: ["v1", "w1"], ...FCTX() };
  E.wake(st, TODAY, ctx.order, ctx.track);
  assert.deepEqual(
    [st.progress.v1.s, st.progress.w1.s, st.progress.v1.due],
    [7, 5, null],
    "each wakes at its last step",
  );
  const pick = E.next(st, ctx);
  assert.equal(pick.ex, pick.id === "v1" ? "fs" : "5");
  // an old 2-day word, w = 0 (14.5): first("good") and one right review after 1 day, lr = due − 2
  let r = E.answer(st, "v1", "fs", true, FCTX());
  const old = FSRS.review(FSRS.first("good"), 1, true);
  const mem = FSRS.review({ S: r4(old.S), D: r4(old.D) }, 2, true);
  assert.equal(r.completed, "later");
  assert.deepEqual([st.progress.v1.st, st.progress.v1.lr], [r4(mem.S), TODAY]);
  const [lo, hi] = FSRS.fuzzRange(FSRS.interval(r4(mem.S), E.TARGET));
  assert.ok(st.progress.v1.iv >= lo && st.progress.v1.iv <= hi && st.progress.v1.iv > 2);
  // a mistake, then right: one wrong review, then it rests interval(S)
  const lr = E.addDays(TODAY, -6);
  st.progress.v1 = word(7, { iv: 6, st: 16.13, df: 2.1, lr });
  E.answer(st, "v1", "fs", false, FCTX());
  E.answer(st, "v1", "fs", false, FCTX());
  const wrong = FSRS.review({ S: 16.13, D: 2.1 }, 6, false);
  assert.deepEqual([st.progress.v1.st, st.progress.v1.s], [r4(wrong.S), 7], "two mistakes: one wrong review");
  r = E.answer(st, "v1", "fs", true, FCTX());
  assert.deepEqual([r.completed, st.progress.v1.iv], ["later", FSRS.interval(r4(wrong.S), E.TARGET)]);
  // three mistakes in a review: back to step 6, learned again (one right sentence), the memory kept
  st.progress.v1 = word(7, { iv: 6, st: 16.13, df: 2.1, lr });
  for (let i = 0; i < 3; i++) r = E.answer(st, "v1", "fs", false, FCTX());
  assert.deepEqual([r.dropped, st.progress.v1.s, st.progress.v1.iv, st.progress.v1.st], [true, 6, 0, r4(wrong.S)]);
  assert.equal(E.formsNeed(st.progress.v1), E.FORMS_NEED);
});

test("forms word: RANDOM asks a form in a sentence; a mistake sends it back to step 7; 'I know this' rests it there", () => {
  const st = { tick: 9, last: null, progress: { v1: word(7, { iv: 3, due: "2099-01-01" }) } };
  const pick = E.randomNext(st, { order: ["v1"], rng: E.seeded(2), track: FCTX().track });
  assert.deepEqual(pick, { id: "v1", ex: "fs" });
  const regular = { tick: 9, last: null, progress: { r1: word(7, { iv: 2, due: "2099-01-01" }) } };
  assert.deepEqual(
    E.randomNext(regular, { order: ["r1"], rng: E.seeded(2), track: () => "formsRegular" }),
    { id: "r1", ex: "fs" },
    "a regular verb too",
  );
  E.randomAnswer(st, "v1", false, { rng: E.seeded(1), track: FCTX().track, today: TODAY });
  assert.deepEqual([st.progress.v1.s, st.progress.v1.iv, st.progress.v1.due, st.progress.v1.p], [7, 3, null, 0]);
  assert.deepEqual([st.progress.v1.lr, st.progress.v1.clean], [TODAY, false]);
  const st2 = { tick: 0, last: null, progress: {} };
  E.markLearned(st2, "r1", TODAY, "formsRegular");
  assert.deepEqual([st2.progress.r1.s, st2.progress.r1.iv, st2.progress.r1.st], [7, 3, FSRS.W[3]]);
});

test("levels shown: six, 0–5; a verb's forms choice is 1a and its forms typing 4a, both counted under 4", () => {
  const show = (track) =>
    E.TRACKS[track].steps.map((s) => {
      const l = E.levelOf(track, s);
      return `${l.label}/${l.bucket}`;
    });
  assert.deepEqual(show("word"), ["0/0", "1/1", "2/2", "3/3", "4/4", "5/5"]);
  assert.deepEqual(show("forms"), ["0/0", "1/1", "2/2", "3/3", "4/4", "1a/4", "4a/4", "5/5"]);
  assert.deepEqual(show("formsRegular"), ["0/0", "1/1", "2/2", "3/3", "4/4", "5/5"]);
  assert.deepEqual(E.levelOf("formsRegular", 6), { label: "4", bucket: 4 }, "a step the path has not: the one before");
  assert.deepEqual(E.levelOf("word", 8), { label: "5", bucket: 5 }, "beyond the last step: the last level");
  for (const track of Object.keys(E.TRACKS))
    for (const s of E.TRACKS[track].steps) assert.ok(E.levelOf(track, s).bucket < E.LEVEL_BUCKETS, `${track} ${s}`);
});

test("tracks: forms words in the six level buckets of the queue summary; a state read on the other track is fitted", () => {
  const st = {
    tick: 0,
    last: null,
    progress: { v1: word(6), v2: word(7, { iv: 1 }), w1: word(5), w2: word(8, { p: 7 }) },
  };
  const q = E.queueSummary(st, ["v1", "v2", "w1", "w2"], TODAY, FCTX().track);
  assert.deepEqual(q.steps, [0, 0, 0, 0, 1, 3], "4a in bucket 4; w2 (step 8 on the word track) in its review stage");
  assert.equal(q.due, 1);
  const x = word(8, { p: 7 });
  E.fit(x, "word");
  assert.deepEqual([x.s, x.p], [5, 0]);
  const y = word(5, { p: 3 });
  E.fit(y, "forms");
  assert.deepEqual([y.s, y.p], [5, 1], "a count above FORMS_NEED is brought down");
});

test("verbs in progress from the path before (steps 0–8) move once to the same exercise on the new path", () => {
  // old: 0 card, 1 choice, 2 forms choice, 3 vowels, 4 letters, 5 infinitive typed, 6 forms choice, 7 forms typing,
  // 8 sentences
  const moved = (s, track = "forms", extra = {}) => {
    const e = word(s, { f: 1, ...extra });
    E.migrateFormsStep(e, track);
    return e;
  };
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5, 6, 7, 8].map((s) => moved(s).s),
    [0, 1, 2, 2, 3, 4, 5, 6, 7],
  );
  assert.deepEqual(
    [5, 6, 7, 8].map((s) => moved(s, "formsRegular").s),
    [4, 4, 4, 7],
    "a regular verb has no sittings: back to typing the infinitive",
  );
  const e = moved(8, "forms", { p: 6, iv: 2, due: "2026-03-29" });
  assert.deepEqual([e.s, e.p, e.f, e.iv, e.due], [7, 1, 0, 2, "2026-03-29"], "rest kept, right answers fitted");
  assert.equal(E.migrateFormsStep(word(3), "word"), false, "words without forms are left alone");
});

test("verbs at their sentence count in the queue limit like every other word (DESIGN 6.3)", () => {
  assert.equal(E.SENTENCE_ROOM, undefined, "no allowance for a sentence stage");
  const order = [...Array.from({ length: E.MAX_ACTIVE }, (_, i) => "v" + i), ...ids(10)];
  const ctx = { order, ...FCTX() };
  const st = {
    tick: 100,
    last: null,
    progress: Object.fromEntries(order.slice(0, E.MAX_ACTIVE).map((id, i) => [id, word(7, { at: 200 + i })])),
  };
  assert.equal(E.next(st, ctx).introduced.length, 0, "a full queue of verbs at their sentence: nothing new");
});

test("debug placeAt: the word placed comes next, also right after a sentence of another verb", () => {
  const st = {
    tick: 50,
    last: "v1",
    progress: { v1: word(7, { at: 60 }), v2: word(3, { at: 70 }), w0001: word(3, { at: 20 }) },
  };
  E.placeAt(st, "v2", 7);
  assert.equal(E.next(st, { order: ["v1", "v2", "w0001"], ...FCTX() }).id, "v2");
});

test("after a sentence of a verb the earliest due word comes, another sentence too", () => {
  const st = {
    tick: 50,
    last: "v1",
    progress: { v1: word(7, { at: 60 }), v2: word(7, { at: 10 }), w0001: word(3, { at: 20 }) },
  };
  assert.equal(E.next(st, { order: ["v1", "v2", "w0001"], ...FCTX() }).id, "v2");
});

test("words without forms behave exactly as before when a track is given", () => {
  const run = (withTrack) => {
    const st = E.newState();
    const order = ids(40);
    const rng = E.seeded(9);
    const learner = E.seeded(4);
    const log = [];
    let day = TODAY;
    for (let i = 0; i < 1500; i++) {
      if (i % 150 === 0) day = E.addDays(day, 1);
      const ctx = { order, today: day, rng, ...(withTrack ? { track: () => "word" } : {}) };
      const p = E.next(st, ctx);
      if (p.done) continue;
      const res = E.answer(st, p.id, p.ex, learner() < 0.85, ctx);
      log.push(p.id + p.ex + JSON.stringify(res));
    }
    return [log, st];
  };
  assert.deepEqual(run(true), run(false));
});

/* ---------------- drills: practice by topic (DESIGN 12) ---------------- */

const D = await import("../app/js/drills.js");
// The verbs of tools/fixtures/forms-set.json as the app builds its words, and a learned state for some of them.
const drillWords = () =>
  formsSet().words.map((x) => ({ id: `verben-test:${x.id}`, w: x.w, a: x.a ?? [], conj: x.conj ?? null }));
const learnedAs = (iv, extra = {}) => word(E.REVIEW, { iv, n: 6, ...extra });
const formsTopic = () => D.topicById("forms");
const deepFreeze = (o) => {
  if (o && typeof o === "object") for (const v of Object.values(Object.freeze(o))) deepFreeze(v);
  return o;
};

test("drills: every topic of the registry has an id, items, an exercise and a name in every language", () => {
  const seen = new Set();
  for (const tp of D.TOPICS) {
    assert.match(tp.id, /^[a-z0-9-]+$/);
    assert.ok(!seen.has(tp.id), `${tp.id} once`);
    seen.add(tp.id);
    assert.equal(typeof tp.items, "function");
    assert.equal(typeof tp.exercise, "function");
    for (const lang of Object.keys(LANGS))
      assert.equal(typeof STR[lang]["drill." + tp.id], "string", `${lang} ${tp.id}`);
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
  const noun = (id, w, a, extra = {}) => ({ id: `kurs:${id}`, w, a, pos: "noun", conj: null, ...extra });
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
  const topic = D.topicById("articles");
  const items = topic.items(words, progress);
  assert.deepEqual(items, [
    { key: "kurs:tisch", id: "kurs:tisch", weight: 1 },
    { key: "kurs:joghurt", id: "kurs:joghurt", weight: 1 },
  ]);
  assert.ok(items.every((it) => X.hasArticleExercise(words.find((w) => w.id === it.id))));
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
    "verben-test:lesen": word(E.FORMS_REVIEW, { iv: 0 }), // at its sentence, never learned
    // dropped out of its review stage (DESIGN 14.3): iv = 0, its memory kept; out until it is learned again
    "verben-test:nehmen": word(6, { iv: 0, st: 9.4, df: 4.2, lr: TODAY, n: 20, w: 3 }),
  };
  const items = formsTopic().items(words, progress);
  assert.deepEqual(
    [...new Set(items.map((it) => it.id))],
    ["verben-test:sein", "verben-test:arbeiten", "verben-test:fahren"],
  );
  assert.equal(items.length, 15, "five slots each");
  const of = (id) => Object.fromEntries(items.filter((it) => it.id === id).map((it) => [it.slot, it.weight]));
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

test("drills: a topic opens with DRILL_MIN items; the screen counts words and items last answered wrong", () => {
  const items = formsTopic().items(drillWords(), { "verben-test:sein": learnedAs(1) });
  const recs = {
    "verben-test:sein|du": { n: 2, w: 1, d: TODAY, x: 1 },
    "verben-test:sein|er": { n: 1, w: 1, d: TODAY, x: 0 },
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
  assert.equal(D.weightOf(it, { n: 3, w: 0, d: TODAY, x: 0 }), 1);
  assert.equal(D.weightOf(it, { n: 3, w: 1, d: TODAY, x: 1 }), 4);
  assert.equal(D.weightOf(it, undefined), 2);
  assert.equal(D.weightOf(irr, { n: 1, w: 0, d: TODAY, x: 0 }), 3);
  assert.equal(D.weightOf(irr, { n: 1, w: 1, d: TODAY, x: 1 }), 12);
  assert.equal(D.weightOf(irr, undefined), 6);
  assert.equal(D.weightOf({ key: "k", id: "a" }, undefined), 2, "no weight of the topic: 1");
  // drawn by weight: over many first picks of a run the shares follow 1 : 3 : 4 : 2
  const items = [
    { key: "a", id: "a", weight: 1 },
    { key: "b", id: "b", weight: 3 },
    { key: "c", id: "c", weight: 1 },
    { key: "d", id: "d", weight: 1 },
  ];
  const recs = {
    a: { n: 2, w: 0, d: TODAY, x: 0 },
    b: { n: 2, w: 0, d: TODAY, x: 0 },
    c: { n: 2, w: 1, d: TODAY, x: 1 },
  };
  const rng = E.seeded(5);
  const count = { a: 0, b: 0, c: 0, d: 0 };
  const N = 20000;
  for (let i = 0; i < N; i++) count[D.nextItem(items, recs, D.newRun(), rng).key]++;
  for (const [k, w] of Object.entries({ a: 1, b: 3, c: 4, d: 2 }))
    assert.ok(Math.abs(count[k] / N - w / 10) < 0.015, `${k}: ${count[k] / N} near ${w / 10}`);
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
  let prev = null;
  for (let i = 0; i < 500; i++) {
    const it = D.nextItem(items, {}, run, rng);
    if (prev) assert.notEqual(it.id, prev.id, "another verb");
    D.noteAnswer(run, it, rng() < 0.7, rng);
    prev = it;
  }
  // one verb only: another slot of it; one item only: that item again
  const one = formsTopic().items(drillWords(), { "verben-test:sein": learnedAs(1) });
  const r1 = D.newRun();
  let p1 = null;
  for (let i = 0; i < 200; i++) {
    const it = D.nextItem(one, {}, r1, rng);
    if (p1) assert.notEqual(it.key, p1.key, "another slot of the same verb");
    D.noteAnswer(r1, it, rng() < 0.7, rng);
    p1 = it;
  }
  const single = [one[0]];
  const r2 = D.newRun();
  D.noteAnswer(r2, single[0], true, rng);
  assert.equal(D.nextItem(single, {}, r2, rng), single[0]);
  assert.equal(D.nextItem([], {}, D.newRun(), rng), null);
});

test("drills rule 1: an item answered wrong comes back after 3 to 6 other items, until it is answered right", () => {
  const items = Array.from({ length: 12 }, (_, i) => ({ key: `s:w${i}|du`, id: `s:w${i}`, weight: 1 }));
  const gaps = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    const rng = E.seeded(seed);
    const run = D.newRun();
    const first = D.nextItem(items, {}, run, rng);
    let misses = 3; // the item is answered wrong three times, then right
    D.noteAnswer(run, first, false, rng);
    let since = 0;
    for (let i = 0; i < 60 && misses > 0; i++) {
      const it = D.nextItem(items, {}, run, rng);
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
  const run = { pos: 5, last: { key: items[5].key, id: items[5].id }, back: [] };
  run.back = [
    { key: items[1].key, at: 4 },
    { key: items[0].key, at: 3 },
  ];
  assert.equal(D.nextItem(items, {}, run, rng), items[0]);
  D.noteAnswer(run, items[0], true, rng);
  assert.equal(D.nextItem(items, {}, run, rng), items[1]);
  // a due item of the verb just shown waits one turn (rule 3)
  const blocked = { pos: 5, last: { key: "s:w9|ich", id: items[0].id }, back: [{ key: items[0].key, at: 2 }] };
  assert.notEqual(D.nextItem(items, {}, blocked, rng), items[0]);
});

test("drills: an answer updates the item's record { n, w, d, x }", () => {
  const drills = {};
  assert.deepEqual(D.record(drills, "forms", "s:sein|du", false, TODAY), { n: 1, w: 1, d: TODAY, x: 1 });
  assert.deepEqual(D.record(drills, "forms", "s:sein|du", true, "2026-03-28"), {
    n: 2,
    w: 1,
    d: "2026-03-28",
    x: 0,
  });
  D.record(drills, "articles", "s:tisch", true, TODAY);
  assert.deepEqual(drills, {
    forms: { "s:sein|du": { n: 2, w: 1, d: "2026-03-28", x: 0 } },
    articles: { "s:tisch": { n: 1, w: 0, d: TODAY, x: 0 } },
  });
  assert.deepEqual(Object.keys(drills.forms["s:sein|du"]), ["n", "w", "d", "x"]);
});

test("drills leave the learning state as it is: items, choice and records never write to learn", () => {
  // learned words with the memory of the review schedule (DESIGN 14.9: a drill never touches st, df or lr)
  const progress = {
    "verben-test:sein": learnedAs(1, { st: 2.3065, df: 2.1181, lr: TODAY }),
    "verben-test:fahren": learnedAs(19, { st: 48.2, df: 5.1, lr: E.addDays(TODAY, -19), due: TODAY }),
    "verben-test:haben": word(3),
  };
  const learn = deepFreeze({ tick: 40, last: "verben-test:haben", progress });
  const words = deepFreeze(drillWords());
  const before = JSON.stringify(learn);
  const drills = {};
  const rng = E.seeded(8);
  const run = D.newRun();
  const items = formsTopic().items(words, learn.progress); // a frozen state: any write would throw
  for (let i = 0; i < 200; i++) {
    const it = D.nextItem(items, drills.forms || {}, run, rng);
    const ok = rng() < 0.7;
    D.record(drills, "forms", it.key, ok, TODAY);
    D.noteAnswer(run, it, ok, rng);
  }
  assert.equal(JSON.stringify(learn), before);
  assert.deepEqual(
    [progress["verben-test:fahren"].st, progress["verben-test:fahren"].df, progress["verben-test:fahren"].lr],
    [48.2, 5.1, E.addDays(TODAY, -19)],
  );
  assert.ok(Object.keys(drills.forms).length > 0);
});

test("checkBackup: drills are optional, any topic id, every record checked strictly (DESIGN 12.4)", () => {
  const withDrills = () => {
    const b = backup();
    b.drills = {
      articles: { "a1-core:w0007": { n: 4, w: 1, d: "2026-12-02", x: 0 } },
      forms: { "kurs-herbst:sein|du": { n: 2, w: 2, d: "2026-12-02", x: 1 } },
      "plural-2": {}, // a topic of a later version
    };
    return b;
  };
  assert.deepEqual(checkBackup(withDrills(), BUILTIN), []);
  assert.deepEqual(checkBackup(backup(), BUILTIN), [], "a backup without drills");
  const rec = (b) => b.drills.forms["kurs-herbst:sein|du"];
  const breakers = {
    "drills as a list": (b) => (b.drills = []),
    "a topic id with capitals": (b) => (b.drills.Forms = {}),
    "an empty topic id": (b) => (b.drills[""] = {}),
    "a topic that is no object": (b) => (b.drills.forms = 3),
    "a bare word id": (b) => (b.drills.forms.w0007 = rec(b)),
    "a bad set id": (b) => (b.drills.forms["Kurs:x|du"] = rec(b)),
    "two parts after the word": (b) => (b.drills.forms["kurs:x|du|er"] = rec(b)),
    "a bad part": (b) => (b.drills.forms["kurs:x|Du"] = rec(b)),
    "a missing field": (b) => delete rec(b).d,
    "an extra field": (b) => (rec(b).t = 1),
    "no answer": (b) => Object.assign(rec(b), { n: 0, w: 0, x: 0 }),
    "more wrong than answers": (b) => (rec(b).w = 3),
    "x other than 0 or 1": (b) => (rec(b).x = 2),
    "x = 1 without a wrong answer": (b) => Object.assign(b.drills.articles["a1-core:w0007"], { w: 0, x: 1 }),
    "a bad day": (b) => (rec(b).d = "today"),
    "n as text": (b) => (rec(b).n = "2"),
  };
  for (const [name, breakIt] of Object.entries(breakers)) {
    const b = withDrills();
    breakIt(b);
    assert.notDeepEqual(checkBackup(b, BUILTIN), [], name);
  }
});

test("drills in storage: saved apart, exported when there are any, imported, cleared by a reset", async () => {
  const drills = { forms: { "verben-test:sein|du": { n: 1, w: 1, d: TODAY, x: 1 } } };
  const { mem } = fakeStorage({ "da1:v2:drills": JSON.stringify(drills) });
  try {
    const store = await loadStore();
    assert.deepEqual(store.S.drills, drills);
    const exp = JSON.parse(JSON.stringify(store.exportData([], new Date(0))));
    assert.deepEqual(exp.drills, drills);
    assert.deepEqual(store.checkBackup(exp, BUILT.builtinSets), []);
    store.resetProgress();
    assert.deepEqual(store.S.drills, {});
    assert.equal(mem.get("da1:v2:drills"), "{}");
    assert.ok(!("drills" in store.exportData([], new Date(0))), "none: the backup has no drills key");
    store.applyBackup(exp);
    assert.deepEqual(store.S.drills, drills);
    assert.equal(mem.get("da1:v2:drills"), JSON.stringify(drills));
    store.applyBackup(learnerBackup());
    assert.deepEqual(store.S.drills, {}, "a backup without drills has none");
    store.applyBackup(exp);
    store.applyBackup({ ...legacyBackup(), drills });
    assert.deepEqual(store.S.drills, {}, "a backup under another app name (legacy conversion) has none");
  } finally {
    delete globalThis.localStorage;
  }
});
