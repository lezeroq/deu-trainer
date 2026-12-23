// The learning engine (src/domain/engine.ts, DESIGN 6.2–6.4) rule by rule: randomness and dates, answering,
// choosing the next exercise, RANDOM, the word card's actions and the queue summary.
// Usage: node --import ./tools/ts-register.mjs --test tools/domain/engine.test.ts   (or `make test`)
process.env.TZ = "Europe/Berlin"; // the dates below cross the summer and winter time switches

import assert from "node:assert/strict";
import test from "node:test";
import * as E from "../../src/domain/engine.ts";
import type { ExerciseId } from "../../src/domain/exercises.ts";
import * as FSRS from "../../src/domain/fsrs.ts";
import type { Learn, WordState } from "../../src/domain/types.ts";
import { ago, between, ids, memory, r4, TODAY, word } from "../test-helpers.ts";
import type { Picked } from "../test-helpers.ts";

// `now` 0 unless given: no word of these tests is put off (DESIGN 17) unless it says so
const ctx = (order: readonly string[], extra: Partial<E.EngineCtx> = {}) => ({
  order,
  today: TODAY,
  rng: E.seeded(1),
  ...extra,
  now: extra.now ?? 0,
});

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
    const st = { tick: 100, last: null, progress: { a: word(s, { mistakes: 1 }) } };
    const res = E.answer(st, "a", String(s) as ExerciseId, true, ctx(["a"]));
    const e = st.progress.a;
    assert.equal(e.step, s + 1);
    assert.equal(e.mistakes, 0);
    assert.equal(st.tick, 101);
    assert.ok(between(e.nextTick, E.GAP_OK, st.tick), `at ${e.nextTick}`);
    assert.equal(res.entered, false);
    assert.equal(st.last, "a");
  }
});

test("correct at step 4 enters the review stage with p = 0 and clean = true", () => {
  const st = { tick: 5, last: null, progress: { a: word(4, { reviewBits: 3, clean: false }) } };
  const res = E.answer(st, "a", "4", true, ctx(["a"]));
  assert.deepEqual(
    [st.progress.a.step, st.progress.a.reviewBits, st.progress.a.clean, res.entered],
    [5, 0, true, true],
  );
});

test("review stage: the first passed exercise sets its bit and schedules the other", () => {
  const st = { tick: 10, last: null, progress: { a: word(5) } };
  const res = E.answer(st, "a", "5", true, ctx(["a"]));
  const e = st.progress.a;
  assert.equal(e.reviewBits, E.BIT_GAP);
  assert.equal(res.completed, null);
  assert.ok(between(e.nextTick, E.GAP_OK, st.tick));
  assert.equal(E.exerciseFor(e, E.seeded(1)), "5a");
});

test("learned for the first time: 5 and 5a passed; first('good') without a wrong answer, else first('hard') (14.3)", () => {
  const cases: [number, FSRS.GradeName, number, number][] = [
    [0, "good", 1, E.TARGET],
    [3, "hard", 1, E.TARGET],
    [0, "good", 2, 0.9], // the learner's target comes in through the context
    [0, "good", 1, 0.5], // a target that is not offered: the default
  ];
  for (const [w, grade, want, target] of cases) {
    const st = {
      tick: 0,
      last: null,
      progress: { a: word(5, { reviewBits: E.BIT_GAP, answers: 9, wrongAnswers: w }) },
    };
    const res = E.answer(st, "a", "5a", true, ctx(["a"], { target }));
    const e = st.progress.a;
    const first = FSRS.first(grade);
    assert.deepEqual(
      [e.stability, e.difficulty, e.lastReviewDay],
      [r4(first.S), r4(first.D), TODAY],
      `${grade}: the state of the model`,
    );
    assert.equal(e.intervalDays, want, `${grade} at ${target}`);
    assert.equal(e.due, E.addDays(TODAY, want));
    assert.deepEqual([e.reviewBits, e.clean, res.completed], [0, true, "first"]);
    assert.ok(E.isResting(e, TODAY));
    assert.ok(!E.isResting(e, E.addDays(TODAY, want)), "awake on its day");
  }
  // one of the two is not enough the first time
  const st = { tick: 0, last: null, progress: { a: word(5) } };
  assert.equal(E.answer(st, "a", "5", true, ctx(["a"])).completed, null);
  assert.equal(st.progress.a.stability, undefined, "no memory before the word is learned");
});

test("a review of a learned word is one exercise, 5 or 5a: right at the first answer grows the rest (14.3)", () => {
  const lr = E.addDays(TODAY, -8);
  for (const ex of ["5", "5a"] as const) {
    const st = {
      tick: 0,
      last: null,
      progress: {
        a: word(5, {
          intervalDays: 8,
          stability: 19.83,
          difficulty: 2.12,
          lastReviewDay: lr,
          answers: 20,
          wrongAnswers: 1,
        }),
      },
    };
    const res = E.answer(st, "a", ex, true, ctx(["a"]));
    const e = st.progress.a;
    const mem = FSRS.review({ S: 19.83, D: 2.12 }, 8, true);
    assert.equal(res.completed, "later");
    assert.deepEqual(
      [e.stability, e.difficulty, e.lastReviewDay, e.reviewBits, e.clean],
      [r4(mem.S), r4(mem.D), TODAY, 0, true],
    );
    const [lo, hi] = FSRS.fuzzRange(19)!; // the rest of 14.1 after 8 days, spread
    assert.equal(FSRS.interval(e.stability!, E.TARGET), 19);
    assert.ok(e.intervalDays >= lo && e.intervalDays <= hi, `rest ${e.intervalDays}`);
    assert.equal(e.due, E.addDays(TODAY, e.intervalDays));
  }
  // a review done late counts for more (14.1: due after 8 days, still known after 30: 39 days, not 19)
  const st = {
    tick: 0,
    last: null,
    progress: {
      a: word(5, { intervalDays: 8, stability: 19.83, difficulty: 2.12, lastReviewDay: E.addDays(TODAY, -30) }),
    },
  };
  E.answer(st, "a", "5", true, ctx(["a"]));
  assert.equal(FSRS.interval(st.progress.a.stability!, E.TARGET), 39);
});

test("a wrong first answer in a review: one wrong review of the model, the word stays until it is right (14.3)", () => {
  const lr = E.addDays(TODAY, -19);
  const st = {
    tick: 0,
    last: null,
    progress: {
      a: word(5, {
        intervalDays: 19,
        stability: 48.2,
        difficulty: 2.1,
        lastReviewDay: lr,
        answers: 30,
        wrongAnswers: 2,
      }),
    },
  };
  E.answer(st, "a", "5a", false, ctx(["a"]));
  const e = st.progress.a;
  const mem = FSRS.review({ S: 48.2, D: 2.1 }, 19, false);
  assert.deepEqual(
    [e.stability, e.difficulty, e.lastReviewDay, e.clean, e.step, e.due],
    [r4(mem.S), r4(mem.D), TODAY, false, 5, null],
  );
  assert.ok(e.stability! < 48.2 && e.difficulty! > 2.1, "a wrong review cuts S and raises D");
  const res = E.answer(st, "a", "5", true, ctx(["a"]));
  assert.equal(res.completed, "later");
  assert.deepEqual(
    [e.stability, e.difficulty, e.lastReviewDay],
    [r4(mem.S), r4(mem.D), TODAY],
    "the right answer after it changes nothing",
  );
  assert.equal(e.intervalDays, FSRS.interval(e.stability!, E.TARGET), "it rests interval(S) days");
});

test("the drop rule in a review keeps st and df: learned again through the steps, then a later review (14.3)", () => {
  const lr = E.addDays(TODAY, -8);
  const st = {
    tick: 0,
    last: null,
    progress: {
      a: word(5, {
        intervalDays: 8,
        stability: 19.83,
        difficulty: 2.12,
        lastReviewDay: lr,
        answers: 30,
        wrongAnswers: 2,
      }),
    },
  };
  E.answer(st, "a", "5", false, ctx(["a"]));
  const after = { st: st.progress.a.stability, df: st.progress.a.difficulty, lr: st.progress.a.lastReviewDay };
  const res = E.answer(st, "a", "5a", false, ctx(["a"]));
  const e = st.progress.a;
  assert.deepEqual([res.dropped, e.step, e.intervalDays, e.reviewBits], [true, 4, 0, 0]);
  assert.deepEqual(
    { st: e.stability, df: e.difficulty, lr: e.lastReviewDay },
    after,
    "the second wrong answer of the waking changes nothing",
  );
  assert.equal(E.wordStatus(e), "learning");
  E.answer(st, "a", "4", true, ctx(["a"]));
  assert.equal(E.exerciseFor(e, E.seeded(1)), "5", "both 5 and 5a again");
  assert.equal(E.answer(st, "a", "5", true, ctx(["a"])).completed, null);
  const done = E.answer(st, "a", "5a", true, ctx(["a"]));
  assert.equal(done.completed, "later", "not a newly learned word");
  assert.deepEqual({ st: e.stability, df: e.difficulty, lr: e.lastReviewDay }, after);
  assert.equal(e.intervalDays, FSRS.interval(e.stability!, E.TARGET));
});

test("wrong: f + 1, not clean, back after 20–30 exercises; the second wrong answer moves one level down", () => {
  const st = { tick: 50, last: null, progress: { a: word(3) } };
  let res = E.answer(st, "a", "3", false, ctx(["a"]));
  let e = st.progress.a;
  assert.deepEqual([e.step, e.mistakes, e.clean, e.wrongAnswers, res.dropped], [3, 1, false, 1, false]);
  assert.ok(between(e.nextTick, E.GAP_BAD, st.tick));
  res = E.answer(st, "a", "3", false, ctx(["a"]));
  e = st.progress.a;
  assert.deepEqual([e.step, e.mistakes, res.dropped], [2, 0, true]);
  assert.deepEqual([e.answers, e.wrongAnswers], [2, 2]);
});

test("wrong twice at step 0 stays at step 0", () => {
  const st = { tick: 0, last: null, progress: { a: word(0) } };
  E.answer(st, "a", "0", false, ctx(["a"]));
  E.answer(st, "a", "0", false, ctx(["a"]));
  assert.deepEqual([st.progress.a.step, st.progress.a.mistakes], [0, 0]);
});

test("wrong twice in the review stage: back to step 4, passed bits and interval cleared", () => {
  const st = {
    tick: 0,
    last: null,
    progress: { a: word(5, { reviewBits: E.BIT_GAP, intervalDays: 3, ...memory(ago(3)) }) },
  };
  E.answer(st, "a", "5a", false, ctx(["a"]));
  assert.deepEqual(
    [st.progress.a.step, st.progress.a.reviewBits, st.progress.a.intervalDays],
    [5, E.BIT_GAP, 3],
    "one wrong keeps all",
  );
  E.answer(st, "a", "5a", false, ctx(["a"]));
  assert.deepEqual(
    [st.progress.a.step, st.progress.a.reviewBits, st.progress.a.intervalDays, st.progress.a.mistakes],
    [4, 0, 0, 0],
  );
});

test("a waking is graded once: a woken word is clean, its first answer the review, the rest of the day not", () => {
  const a = word(5, {
    intervalDays: 3,
    due: TODAY,
    clean: false,
    stability: 7.32,
    difficulty: 2.11,
    lastReviewDay: ago(3),
  });
  const st = { tick: 0, last: null, progress: { a } };
  E.wake(st, TODAY, ["a"], null, 0);
  assert.equal(st.progress.a.clean, true);
  E.answer(st, "a", "5", false, ctx(["a"]));
  const once = st.progress.a.stability;
  assert.equal(once, r4(FSRS.review({ S: 7.32, D: 2.11 }, 3, false).S));
  E.answer(st, "a", "5", true, ctx(["a"]));
  assert.equal(st.progress.a.stability, once);
});

test("exerciseFor: steps 0–4 are their level; review: 5 then 5a on the first pass, random later", () => {
  for (let s = 0; s < 5; s++) assert.equal(E.exerciseFor(word(s), E.seeded(1)), String(s));
  assert.equal(E.exerciseFor(word(5), E.seeded(1)), "5");
  assert.equal(E.exerciseFor(word(5, { reviewBits: E.BIT_GAP }), E.seeded(1)), "5a");
  assert.equal(
    E.exerciseFor(word(5, { reviewBits: E.BIT_RECALL, intervalDays: 2, ...memory(ago(2)) }), E.seeded(1)),
    "5",
  );
  const rng = E.seeded(9);
  const seen = new Set(
    Array.from({ length: 50 }, () => E.exerciseFor(word(5, { intervalDays: 2, ...memory(ago(2)) }), rng)),
  );
  assert.deepEqual([...seen].sort(), ["5", "5a"]);
});

test("a resting word wakes on its day at step 5 with p = 0, at = 0, clean = true", () => {
  const st = {
    tick: 300,
    last: null,
    progress: {
      a: word(5, { intervalDays: 2, due: TODAY, clean: false, nextTick: 120, ...memory(ago(2)) }),
      b: word(5, { intervalDays: 2, due: E.addDays(TODAY, 1), ...memory(ago(1)) }),
    },
  };
  assert.equal(E.wake(st, TODAY, Object.keys(st.progress), null, 0), 1);
  assert.deepEqual(
    [st.progress.a.step, st.progress.a.reviewBits, st.progress.a.nextTick, st.progress.a.clean, st.progress.a.due],
    [5, 0, 0, true, null],
  );
  assert.equal(st.progress.b.due, E.addDays(TODAY, 1));
});

test("waking is gradual: at most REVIEW_ROOM review-stage words in the queue, earliest day first", () => {
  const order = ids(E.REVIEW_ROOM + 10);
  const st: Learn = { tick: 0, last: null, progress: {} };
  order.forEach(
    (id, i) => (st.progress[id] = word(5, { intervalDays: 2, due: ago(i % 3), ...memory(ago((i % 3) + 2)) })),
  );
  st.progress[order[0]!] = word(5, { intervalDays: 1, ...memory(ago(1)) }); // already reviewing
  assert.equal(E.wake(st, TODAY, order, null, 0), E.REVIEW_ROOM - 1);
  const woken = order.filter((id) => E.isActive(st.progress[id], 0));
  assert.equal(woken.length, E.REVIEW_ROOM);
  const waiting = order.filter((id) => E.isDue(st.progress[id], TODAY));
  assert.ok(
    waiting.every((id) => st.progress[id]!.due! >= E.addDays(TODAY, -1)),
    "the oldest days woke first",
  );
  assert.equal(E.wake(st, TODAY, order, null, 0), 0, "no room left");
  E.answer(st, woken[1]!, "5", true, ctx(order));
  E.answer(st, woken[1]!, "5a", true, ctx(order));
  assert.equal(E.wake(st, TODAY, order, null, 0), 1, "a completed review makes room for the next one");
});

test("waking never fills the queue beyond MAX_ACTIVE", () => {
  const order = ids(E.MAX_ACTIVE + 5);
  const st: Learn = { tick: 0, last: null, progress: {} };
  order.slice(0, E.MAX_ACTIVE - 2).forEach((id) => (st.progress[id] = word(1)));
  order
    .slice(E.MAX_ACTIVE - 2)
    .forEach((id) => (st.progress[id] = word(5, { intervalDays: 1, due: TODAY, ...memory(ago(1)) })));
  assert.equal(E.wake(st, TODAY, order, null, 0), 2);
});

/* ---------------- 6.3 choosing the next exercise ---------------- */

test("the first exercise introduces 10 new words in order, due one after another", () => {
  const order = ids(30);
  const st = E.newState();
  const pick = E.next(st, ctx(order)) as Picked;
  assert.deepEqual(pick.introduced, order.slice(0, 10));
  assert.equal(pick.id, order[0]);
  assert.equal(pick.ex, "0");
  assert.deepEqual(
    order.slice(0, 10).map((id) => st.progress[id]!.nextTick),
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  );
  assert.equal(st.progress[order[10]!], undefined);
});

test("a beginner sees ten cards, then ten more mixed with the first ten one level up", () => {
  const order = ids(100);
  const st = E.newState();
  const c = ctx(order);
  const seen: [string, ExerciseId][] = [];
  for (let i = 0; i < 30; i++) {
    const p = E.next(st, c) as Picked;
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
  const st: Learn = { tick: 100, last: null, progress: {} };
  for (const id of order.slice(0, 4)) st.progress[id] = word(1, { nextTick: 500 });
  for (const id of order.slice(4, 10)) st.progress[id] = word(4, { nextTick: 90 });
  const p = E.next(st, ctx(order));
  assert.equal(p.introduced.length, E.BATCH, "4 young words < 5");
  const st2: Learn = { tick: 100, last: null, progress: {} };
  for (const id of order.slice(0, 5)) st2.progress[id] = word(2, { nextTick: 90 });
  assert.equal(E.next(st2, ctx(order)).introduced.length, 0, "5 young words are enough");
});

test("rule 1 and 3: no new words while MAX_ACTIVE words are active", () => {
  const order = ids(E.MAX_ACTIVE + 20);
  const st: Learn = { tick: 10, last: null, progress: {} };
  for (const id of order.slice(0, E.MAX_ACTIVE)) st.progress[id] = word(4, { nextTick: 500 });
  const p = E.next(st, ctx(order)) as Picked;
  assert.equal(p.introduced.length, 0);
  assert.ok(order.slice(0, E.MAX_ACTIVE).includes(p.id), "an active word is taken early");
});

test("rule 2: the eligible word with the smallest at, ties by order, never the word just shown", () => {
  const order = ids(8);
  const st: Learn = { tick: 100, last: "w0002", progress: {} };
  order.forEach((id) => (st.progress[id] = word(3, { nextTick: 200 })));
  st.progress.w0005!.nextTick = 95;
  st.progress.w0003!.nextTick = 95;
  st.progress.w0002!.nextTick = 10; // just shown: skipped although its at is the smallest
  assert.equal((E.next(st, ctx(order)) as Picked).id, "w0003");
});

test("rule 3: nothing eligible, room left: a new batch starts", () => {
  const order = ids(30);
  const st: Learn = { tick: 100, last: null, progress: {} };
  for (const id of order.slice(0, 10)) st.progress[id] = word(3, { nextTick: 150 });
  const p = E.next(st, ctx(order)) as Picked;
  assert.deepEqual(p.introduced, order.slice(10, 20));
  assert.equal(p.id, order[10]);
});

test("rule 4: nothing eligible and no new words: the earliest word is taken early", () => {
  const order = ids(3);
  const st: Learn = { tick: 100, last: "w0001", progress: {} };
  st.progress.w0001 = word(3, { nextTick: 101 });
  st.progress.w0002 = word(3, { nextTick: 130 });
  st.progress.w0003 = word(3, { nextTick: 120 });
  assert.equal((E.next(st, ctx(order)) as Picked).id, "w0003", "the word just shown is skipped");
  const solo = { tick: 100, last: "w0001", progress: { w0001: word(3, { nextTick: 101 }) } };
  assert.equal((E.next(solo, ctx(["w0001"])) as Picked).id, "w0001", "unless it is the only one");
});

test("rule 2 with only the last word eligible prefers another active word over a repeat", () => {
  const order = ids(2);
  const st = {
    tick: 100,
    last: "w0001",
    progress: { w0001: word(3, { nextTick: 90 }), w0002: word(3, { nextTick: 140 }) },
  };
  assert.equal((E.next(st, ctx(order)) as Picked).id, "w0002");
});

test("rule 5: no active words and nothing new: done for today", () => {
  const order = ids(3);
  const st: Learn = { tick: 0, last: null, progress: {} };
  for (const id of order) st.progress[id] = word(5, { intervalDays: 1, due: E.addDays(TODAY, 1), ...memory(TODAY) });
  const p = E.next(st, ctx(order));
  assert.equal(p.done, true);
  assert.equal(
    (E.next(st, ctx(order, { today: E.addDays(TODAY, 1) })) as Picked).id,
    order[0],
    "the next day they are back",
  );
});

test("words outside the enabled sets are neither shown nor introduced, and keep their progress", () => {
  const core = ids(3),
    extra = ids(3, 100);
  const st: Learn = { tick: 0, last: null, progress: {} };
  for (const id of core) st.progress[id] = word(5, { intervalDays: 1, due: E.addDays(TODAY, 1), ...memory(TODAY) });
  st.progress[extra[0]!] = word(2);
  assert.equal(E.next(st, ctx(core)).done, true);
  assert.deepEqual(st.progress[extra[0]!], word(2));
  const p = E.next(st, ctx([...core, ...extra])) as Picked;
  assert.equal(p.id, extra[0]);
});

test("woken reviews come before learning words (at = 0)", () => {
  const order = ids(12);
  const st: Learn = { tick: 500, last: null, progress: {} };
  for (const id of order.slice(0, 10)) st.progress[id] = word(2, { nextTick: 480 });
  st.progress.w0012 = word(5, { intervalDays: 2, due: TODAY, ...memory(ago(2)) });
  const p = E.next(st, ctx(order)) as Picked;
  assert.equal(p.id, "w0012");
});

/* ---------------- 6.4 RANDOM ---------------- */

test("RANDOM picks only learned words, avoids the last one, and offers 5 and 5a", () => {
  const order = ids(6);
  const st: Learn = { tick: 0, last: "w0001", progress: {} };
  st.progress.w0001 = word(5, { intervalDays: 1, due: E.addDays(TODAY, 1), ...memory(TODAY) });
  st.progress.w0002 = word(5, { intervalDays: 3, due: E.addDays(TODAY, 3), ...memory(TODAY) });
  st.progress.w0003 = word(3);
  const c = ctx(order, { rng: E.seeded(5) });
  const picks = Array.from({ length: 40 }, () => E.randomNext(st, c));
  assert.ok(picks.every((p) => p.id === "w0002"));
  assert.deepEqual([...new Set(picks.map((p) => p.ex))].sort(), ["5", "5a"]);
  assert.equal(E.randomNext({ tick: 0, last: null, progress: { w0003: word(3) } }, c).done, true);
});

test("RANDOM: a correct answer changes nothing in the schedule; a wrong one sends the word back", () => {
  const due = E.addDays(TODAY, 2);
  const learned = FSRS.review(FSRS.first("good"), 1, true);
  const mem = { stability: r4(learned.S), difficulty: r4(learned.D), lastReviewDay: ago(1) };
  const st = {
    tick: 20,
    last: null,
    progress: { a: word(5, { intervalDays: 3, due, nextTick: 3, answers: 8, ...mem }) },
  };
  const before = { ...st.progress.a };
  assert.equal(E.randomAnswer(st, "a", true, ctx(["a"])).relearn, false);
  assert.deepEqual(st.progress.a, { ...before, answers: 9 }, "only the exercise is counted");
  assert.equal(E.randomAnswer(st, "a", false, ctx(["a"])).relearn, true);
  const e = st.progress.a;
  assert.deepEqual(
    [e.step, e.due, e.reviewBits, e.mistakes, e.clean, e.intervalDays],
    [5, null, 0, 0, false, 3],
    "iv keeps the last rest",
  );
  assert.ok(between(e.nextTick, E.GAP_BAD, st.tick));
  const wrong = FSRS.review({ S: mem.stability, D: mem.difficulty }, E.daysBetween(mem.lastReviewDay, TODAY), false);
  assert.deepEqual(
    [e.stability, e.difficulty, e.lastReviewDay],
    [r4(wrong.S), r4(wrong.D), TODAY],
    "a wrong review of the model (14.3)",
  );
  // back in the queue, graded for this waking: a mistake there does not count twice, a right answer rests it
  E.answer(st, "a", "5", false, ctx(["a"]));
  assert.equal(e.stability, r4(wrong.S));
  E.answer(st, "a", "5a", true, ctx(["a"]));
  assert.deepEqual([e.intervalDays, e.stability], [FSRS.interval(r4(wrong.S), E.TARGET), r4(wrong.S)]);
});

/* ---------------- word card actions and summaries ---------------- */

test("'I know this' learns a new word at once: first('easy') and its rest, no exercise (14.3)", () => {
  const st: Learn = { tick: 77, last: "b", progress: { b: word(1, { nextTick: 200 }) } };
  const res = E.markLearned(st, "a", TODAY);
  const e = st.progress.a!;
  assert.deepEqual(
    [e.step, e.reviewBits, e.mistakes, e.clean, e.intervalDays, e.due],
    [5, 0, 0, true, 3, E.addDays(TODAY, 3)],
  );
  assert.deepEqual([e.stability, e.difficulty, e.lastReviewDay], [FSRS.W[3], 1, TODAY]);
  assert.deepEqual([e.answers, e.wrongAnswers, st.tick, st.last], [0, 0, 77, "b"], "no exercise is counted");
  assert.deepEqual(res, { prev: null, counted: true, isNew: true, added: null });
  assert.equal(E.wordStatus(e), "learned");
  assert.ok(E.isResting(e, E.addDays(TODAY, 2)) && !E.isResting(e, E.addDays(TODAY, 3)), "back in 3 days");
  assert.equal((E.next(st, ctx(["a", "b"])) as Picked).id, "b", "it left the queue");
  // with the engine's rng the rest is spread over the fuzz range of 3 days; the target sets it as for any rest
  const days = new Set<number>();
  for (let i = 1; i < 40; i++) {
    const s2: Learn = { tick: 0, last: null, progress: {} };
    E.markLearned(s2, "a", TODAY, "word", { rng: E.seeded(i), now: 0 });
    days.add(s2.progress.a!.intervalDays);
  }
  assert.deepEqual([...days].sort(), [2, 3, 4]);
  const s3: Learn = { tick: 0, last: null, progress: {} };
  E.markLearned(s3, "a", TODAY, "word", { target: 0.9, now: 0 });
  assert.equal(s3.progress.a!.intervalDays, 8);
});

test("'I know this' on a word in learning keeps its totals; on a learned word it is not counted again", () => {
  const st = {
    tick: 10,
    last: null,
    progress: { a: word(3, { mistakes: 1, clean: false, answers: 4, wrongAnswers: 1, nextTick: 30 }) },
  };
  const res = E.markLearned(st, "a", TODAY);
  assert.equal(res.counted, true);
  assert.deepEqual(res.prev, word(3, { mistakes: 1, clean: false, answers: 4, wrongAnswers: 1, nextTick: 30 }));
  assert.deepEqual(
    [st.progress.a.answers, st.progress.a.wrongAnswers, st.progress.a.intervalDays, st.progress.a.stability],
    [4, 1, 3, FSRS.W[3]],
  );
  assert.equal(E.markLearned(st, "a", TODAY).counted, false, "already learned");
  const dropped = { tick: 0, last: null, progress: { a: word(4, { answers: 9 }) } }; // fell out of review: iv = 0
  assert.equal(E.markLearned(dropped, "a", TODAY).counted, true);
  const resting = {
    tick: 0,
    last: null,
    progress: { a: word(5, { intervalDays: 2, due: E.addDays(TODAY, 1), ...memory(ago(1)) }) },
  };
  assert.equal(E.markLearned(resting, "a", TODAY).counted, false);
  assert.ok(resting.progress.a.due! > E.addDays(TODAY, 1), "it rests longer than before the mark");
});

test("'I know this' on a word with a memory state: an easy right review, never a shorter rest (14.3, 21)", () => {
  // a mastered word: its memory grows from where it was, it stays mastered and comes back later than it would have
  const mem = { ...memory(ago(89)), stability: 222.5, difficulty: 3 };
  const st: Learn = {
    tick: 5,
    last: null,
    progress: {
      a: word(5, { intervalDays: 89, due: E.addDays(TODAY, 60), answers: 12, ...mem, lastReviewDay: ago(29) }),
    },
  };
  const res = E.markLearned(st, "a", TODAY);
  const e = st.progress.a!;
  const easy = FSRS.review({ S: 222.5, D: 3 }, 29, "easy");
  assert.deepEqual([e.stability, e.difficulty, e.lastReviewDay], [r4(easy.S), r4(easy.D), TODAY]);
  assert.ok(e.stability! > 222.5);
  assert.equal(e.intervalDays, FSRS.interval(r4(easy.S), E.TARGET, E.MAX_IV));
  assert.equal(E.wordStatus(e), "mastered");
  assert.ok(e.due! > E.addDays(TODAY, 60));
  assert.deepEqual([res.counted, res.isNew, e.answers], [false, false, 12]);
  // marked on the day of its last review (t = 0, the rest spread shorter by the fuzz): its day stays where it was
  for (let i = 1; i < 30; i++) {
    const s2: Learn = {
      tick: 0,
      last: null,
      progress: { a: word(5, { intervalDays: 20, due: E.addDays(TODAY, 20), ...memory(TODAY) }) },
    };
    s2.progress.a!.stability = 50;
    E.markLearned(s2, "a", TODAY, "word", { rng: E.seeded(i), now: 0 });
    assert.ok(s2.progress.a!.due! >= E.addDays(TODAY, 20), `seed ${i}`);
    assert.equal(s2.progress.a!.intervalDays, E.daysBetween(TODAY, s2.progress.a!.due!));
  }
  // the device's date went back a day since the longest rest was set: its day stays, the rest is MAX_IV, not 181
  const due = E.addDays(TODAY, E.MAX_IV + 1);
  const back = { ...memory(ago(29)), stability: 451.2, lastReviewDay: E.addDays(TODAY, 1) };
  const s4: Learn = { tick: 0, last: null, progress: { a: word(5, { intervalDays: E.MAX_IV, due, ...back }) } };
  E.markLearned(s4, "a", TODAY);
  assert.deepEqual([s4.progress.a!.due, s4.progress.a!.intervalDays], [due, E.MAX_IV]);
  // a word that dropped out of its review stage keeps its memory too, and counts as learned again
  const dropped: Learn = {
    tick: 0,
    last: null,
    progress: { a: word(4, { answers: 9, wrongAnswers: 3, ...memory(ago(10)) }) },
  };
  const before = dropped.progress.a!.stability!;
  assert.deepEqual(E.markLearned(dropped, "a", TODAY).counted, true);
  assert.equal(
    dropped.progress.a!.stability,
    r4(FSRS.review({ S: before, D: memory(ago(10)).difficulty! }, 10, "easy").S),
  );
});

test("a word marked before its first answer is new on the day of the mark, not on its first review (21)", () => {
  // never answered, introduced or not: new now; the first answer later is not new
  for (const prior of [undefined, word(0, { nextTick: 3 })]) {
    const st: Learn = { tick: 4, last: null, progress: prior ? { a: prior } : {} };
    assert.equal(E.markLearned(st, "a", TODAY).isNew, true);
    const later = E.addDays(TODAY, 3);
    E.wake(st, later, ["a"], null, 0);
    const out = E.answer(st, "a", "5", true, ctx(["a"], { today: later }));
    assert.deepEqual([out.isNew, out.completed], [false, "later"]);
  }
  // answered before, or marked before: not new
  const answered: Learn = { tick: 4, last: null, progress: { a: word(2, { answers: 3 }) } };
  assert.equal(E.markLearned(answered, "a", TODAY).isNew, false);
  assert.equal(E.markLearned(answered, "a", TODAY).isNew, false, "marked again");
  // a new word's first answer is new as before
  const fresh: Learn = { tick: 0, last: null, progress: {} };
  assert.equal(E.answer(fresh, "a", "0", true, ctx(["a"])).isNew, true);
});

test("undo of 'I know this' restores the previous state exactly, or makes the word new again", () => {
  const before = word(2, { mistakes: 1, nextTick: 44, answers: 3, wrongAnswers: 1 });
  const st = { tick: 10, last: null, progress: { a: { ...before } } };
  const { prev } = E.markLearned(st, "a", TODAY);
  E.undoWord(st, "a", prev);
  assert.deepEqual(st.progress.a, before);
  const st2: Learn = { tick: 10, last: null, progress: {} };
  E.undoWord(st2, "n", E.markLearned(st2, "n", TODAY).prev);
  assert.deepEqual(st2.progress, {});
});

test("'I know this' on a young word: the next new word takes its place at once, due now", () => {
  const order = ids(15);
  const ctx = { order, now: 0 };
  const young = (n: number) =>
    Object.fromEntries(order.slice(0, n).map((id, i) => [id, word(i % 3, { nextTick: 20 + i })]));
  // a young word of the queue: the next new word (w0011) comes in at step 0, due now
  let st = { tick: 30, last: null, progress: young(10) };
  let r = E.markLearned(st, "w0002", TODAY, "word", ctx);
  assert.equal(r.added, "w0011");
  assert.deepEqual([st.progress.w0011!.step, st.progress.w0011!.nextTick, st.progress.w0011!.answers], [0, 30, 0]);
  assert.equal(
    order.filter((id) => E.isActive(st.progress[id], 0) && st.progress[id]!.step <= 2).length,
    10,
    "as many young words as before",
  );
  // not for a word at step 3 or higher, a learned or resting word, or one never introduced
  st = { tick: 30, last: null, progress: { ...young(10), w0003: word(3) } };
  assert.equal(E.markLearned(st, "w0003", TODAY, "word", ctx).added, null, "step 3");
  st = { tick: 30, last: null, progress: { ...young(10), w0003: word(1, { intervalDays: 2, ...memory(ago(9)) }) } };
  assert.equal(E.markLearned(st, "w0003", TODAY, "word", ctx).added, null, "learned once");
  st = {
    tick: 30,
    last: null,
    progress: { ...young(10), w0003: word(5, { intervalDays: 2, due: E.addDays(TODAY, 1), ...memory(ago(1)) }) },
  };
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
  assert.equal(E.markLearned(st, full[0]!, TODAY, "word", { order: full, now: 0 }).added, null, "no room");
  st = { tick: 30, last: null, progress: young(15) };
  assert.equal(E.markLearned(st, "w0001", TODAY, "word", ctx).added, null, "no new words left");
  st = { tick: 30, last: null, progress: young(10) };
  assert.equal(E.markLearned(st, "w0001", TODAY).added, null, "no context: as before");
  // undo: the word as it was, the replacement gone again; it stays once answered or while on the screen
  st = { tick: 30, last: null, progress: young(10) };
  const before = structuredClone(st.progress);
  r = E.markLearned(st, "w0002", TODAY, "word", ctx);
  E.undoWord(st, "w0002", r.prev, r.added ? [r.added] : []);
  assert.deepEqual(st.progress, before, "undo restores exactly");
  r = E.markLearned(st, "w0002", TODAY, "word", ctx);
  E.answer(st, r.added!, "0", true, { today: TODAY, rng: E.seeded(1) });
  E.undoWord(st, "w0002", r.prev, r.added ? [r.added] : []);
  assert.ok(st.progress.w0011 && st.progress.w0011.answers === 1, "an answered replacement stays");
  st = { tick: 30, last: null, progress: young(10) };
  r = E.markLearned(st, "w0002", TODAY, "word", ctx);
  E.undoWord(st, "w0002", r.prev, r.added ? [r.added] : [], r.added);
  assert.ok(st.progress.w0011, "kept while it is on the screen");
});

test("'learn again' makes the word new", () => {
  const st = { tick: 0, last: "a", progress: { a: word(5, { intervalDays: 3, ...memory(ago(3)) }) } };
  E.resetWord(st, "a");
  assert.deepEqual([st.progress.a, st.last], [undefined, null]);
});

test("undo of 'learn again' restores the entry exactly and the word shown last", () => {
  const before = word(5, {
    intervalDays: 3,
    due: E.addDays(TODAY, 2),
    reviewBits: 1,
    answers: 9,
    wrongAnswers: 2,
    ...memory(ago(3)),
  });
  const st = { tick: 7, last: "a", progress: { a: structuredClone(before), b: word(1) } };
  const saved = E.resetWord(st, "a");
  assert.deepEqual([st.progress.a, st.last], [undefined, null]);
  st.progress.b.answers = 4; // other words change meanwhile and keep their change
  E.restoreWord(st, "a", saved);
  assert.deepEqual(st.progress.a, before);
  assert.equal(st.last, "a");
  assert.equal(st.progress.b.answers, 4);
  // the restored entry is a copy: changing it leaves the saved one (a second undo) as it was
  st.progress.a.answers = 99;
  assert.equal(saved.prev!.answers, 9);
  // not the word shown last: it stays as it is; another word shown since: that one stays last
  const st2 = { tick: 0, last: "b", progress: { a: word(2), b: word(1) } };
  E.restoreWord(st2, "a", E.resetWord(st2, "a"));
  assert.deepEqual([st2.progress.a, st2.last], [word(2), "b"]);
  const st3 = { tick: 0, last: "a", progress: { a: word(2) } };
  const s3 = E.resetWord(st3, "a");
  st3.last = "c";
  E.restoreWord(st3, "a", s3);
  assert.equal(st3.last, "c");
  // a word without progress: nothing to put back
  const st4: Learn = { tick: 0, last: null, progress: {} };
  E.restoreWord(st4, "x", E.resetWord(st4, "x"));
  assert.deepEqual(st4.progress, {});
});

test("queueSummary counts new, by step, due, resting and mastered words of the enabled sets", () => {
  const order = ids(8);
  const st: Learn = { tick: 0, last: null, progress: {} };
  st.progress.w0001 = word(0);
  st.progress.w0002 = word(3);
  st.progress.w0003 = word(5, { intervalDays: 2, ...memory(ago(2)) }); // reviewing
  // mastered: a rest of 21 days; learned: 20
  st.progress.w0004 = word(5, { intervalDays: E.MATURE_IV, due: E.addDays(TODAY, 1), ...memory(ago(E.MATURE_IV - 1)) });
  st.progress.w0005 = word(5, {
    intervalDays: E.MATURE_IV - 1,
    due: E.addDays(TODAY, 3),
    ...memory(ago(E.MATURE_IV - 4)),
  });
  st.progress.w0999 = word(2); // not in the enabled sets
  const q = E.queueSummary(st, order, TODAY, null, 0);
  assert.deepEqual(q.steps, [1, 0, 0, 1, 0, 1]);
  assert.deepEqual([q.fresh, q.active, q.due, q.resting, q.tomorrow, q.learned, q.mastered], [3, 3, 1, 2, 1, 3, 1]);
  assert.deepEqual(
    ["w0006", "w0001", "w0003", "w0004"].map((id) => E.wordStatus(st.progress[id])),
    ["new", "learning", "learned", "mastered"],
  );
});

/* ---------------- put off for an hour (DESIGN 17) ---------------- */

const NOW = Date.UTC(2026, 2, 27, 11); // TODAY, noon in Berlin
const LATER = NOW + E.SNOOZE_MS; // the hour is over

test("put off: snooze sets sn = now + an hour and nothing else; no tick, no answer, no memory change", () => {
  const st: Learn = {
    tick: 40,
    last: "b",
    progress: {
      a: word(3, { mistakes: 1, nextTick: 30, answers: 7, wrongAnswers: 3, lastAnswerMs: 5, ...memory(ago(2)) }),
    },
  };
  const before = structuredClone(st);
  const prev = E.snooze(st, "a", NOW);
  assert.deepEqual(prev, before.progress.a, "the state before, for the undo");
  assert.deepEqual(st, { ...before, progress: { a: { ...before.progress.a!, snoozedUntilMs: NOW + E.SNOOZE_MS } } });
  assert.equal(E.SNOOZE_MS, 3_600_000);
  assert.ok(E.isPutOff(st.progress.a, NOW) && E.isPutOff(st.progress.a, LATER - 1));
  assert.ok(!E.isPutOff(st.progress.a, LATER) && !E.isActive(st.progress.a, NOW) && E.isActive(st.progress.a, LATER));
  assert.equal(E.snooze(st, "x", NOW), null, "a word without progress is left as it is");
  assert.equal("x" in st.progress, false);
  E.undoWord(st, "a", prev);
  assert.deepEqual(st, before, "undo restores the state before the tap");
});

test("put off: never chosen, the only word left included; after the hour it is back with its step and at", () => {
  const order = ids(3);
  const st: Learn = { tick: 100, last: null, progress: {} };
  st.progress.w0001 = word(3, { nextTick: 10, mistakes: 1 }); // the earliest: it would come next
  st.progress.w0002 = word(3, { nextTick: 50 });
  st.progress.w0003 = word(3, { nextTick: 60 });
  E.snooze(st, "w0001", NOW);
  const kept = { ...st.progress.w0001 };
  for (let i = 0; i < 20; i++) {
    const p = E.next(st, ctx(order, { now: NOW + i * 60_000 })) as Picked;
    assert.notEqual(p.id, "w0001");
    st.last = p.id;
  }
  const solo: Learn = { tick: 100, last: null, progress: { w0001: word(3, { nextTick: 10, snoozedUntilMs: LATER }) } };
  assert.equal(E.next(solo, ctx(["w0001"], { now: NOW })).done, true, "the only active word put off: done");
  st.last = null;
  const back = E.next(st, ctx(order, { now: LATER })) as Picked;
  assert.equal(back.id, "w0001", "after the hour: its at is still the smallest");
  assert.deepEqual(st.progress.w0001, kept, "step, mistakes and at unchanged; sn stays until an answer or a mark");
});

test("put off: not counted towards MAX_ACTIVE or LOW_WATER, so a new batch comes in", () => {
  const order = ids(E.MAX_ACTIVE + 20);
  const full: Learn = { tick: 10, last: null, progress: {} };
  for (const id of order.slice(0, E.MAX_ACTIVE)) full.progress[id] = word(4, { nextTick: 500 });
  const off = order[3]!;
  E.snooze(full, off, NOW);
  const p = E.next(full, ctx(order, { now: NOW })) as Picked;
  assert.deepEqual(p.introduced, order.slice(E.MAX_ACTIVE, E.MAX_ACTIVE + E.BATCH), "the queue is full but one");
  assert.notEqual(p.id, off);
  // the same queue an hour later is full again: nothing comes in
  const again: Learn = { tick: 10, last: null, progress: {} };
  for (const id of order.slice(0, E.MAX_ACTIVE)) again.progress[id] = word(4, { nextTick: 500 });
  E.snooze(again, off, NOW);
  assert.equal(E.next(again, ctx(order, { now: LATER })).introduced.length, 0);

  const young = ids(40);
  const st: Learn = { tick: 100, last: null, progress: {} };
  for (const id of young.slice(0, E.LOW_WATER)) st.progress[id] = word(2, { nextTick: 90 });
  E.snooze(st, young[0]!, NOW);
  const q = E.next(st, ctx(young, { now: NOW })) as Picked;
  assert.equal(q.introduced.length, E.BATCH, "LOW_WATER young words, one of them put off: too few");
  assert.notEqual(q.id, young[0]);
});

test("put off with a backlog of due reviews: the place it frees goes to new words, not to a waiting review", () => {
  // the owner's state: a full queue of verbs at their sittings and step 7 and words at steps 2–4 (two young), due
  // reviews waiting (waking is held back by MAX_ACTIVE), new words left
  const verbs = Array.from({ length: 20 }, (_, i) => `v${String(i).padStart(2, "0")}`);
  const words = ids(11);
  const track = (id: string): E.Track => (id.startsWith("v") ? "forms" : "word");
  for (const [backlog, atSeven] of [
    [0, 3],
    [10, 3],
    [30, 3],
    [60, 3],
    [30, 9], // the review room is full: nothing wakes anyway
  ] as const) {
    const due = ids(backlog, 500);
    const fresh = ids(50, 900);
    const order = [...verbs, ...words, ...due, ...fresh];
    const st: Learn = { tick: 1000, last: null, progress: {} };
    verbs.forEach((id, i) => (st.progress[id] = word(i < atSeven ? 7 : i % 2 ? 6 : 5, { nextTick: 1100 + i })));
    words.forEach((id, i) => (st.progress[id] = word(i < 2 ? 2 : 3 + (i % 2), { nextTick: 1050 + i })));
    for (const id of due) st.progress[id] = word(5, { intervalDays: 3, due: TODAY, ...memory(ago(3)) });
    const c = ctx(order, { track, now: NOW });
    const what = `backlog ${backlog}, ${atSeven} verbs at step 7`;
    assert.equal(E.next(structuredClone(st), c).introduced.length, 0, `${what}: the full queue takes nothing new`);
    E.snooze(st, verbs[atSeven]!, NOW); // a verb at its sitting
    const p = E.next(st, c) as Picked;
    assert.deepEqual(p.introduced, fresh.slice(0, E.BATCH), `${what}: a new batch comes in`);
    assert.ok(
      due.every((id) => st.progress[id]!.due === TODAY),
      `${what}: no review woke into the freed place`,
    );
    assert.notEqual(p.id, verbs[atSeven]);
  }
  // waking still has the room the queue has besides the put-off card
  const order = [...ids(30), ...ids(2, 500)];
  const st: Learn = { tick: 10, last: null, progress: {} };
  for (const id of order.slice(0, 30)) st.progress[id] = word(3, { nextTick: 500 });
  for (const id of ids(2, 500)) st.progress[id] = word(5, { intervalDays: 3, due: TODAY, ...memory(ago(3)) });
  E.snooze(st, order[0]!, NOW);
  assert.equal(E.wake(st, TODAY, order, null, NOW), 1, "29 active + 1 put off: one place for a review");
});

test("put off: an sn more than an hour ahead of now counts as passed (a clock set back, a bad backup)", () => {
  const order = ids(2);
  const st: Learn = { tick: 100, last: null, progress: {} };
  st.progress.w0001 = word(3, { nextTick: 10, snoozedUntilMs: NOW + E.SNOOZE_MS });
  st.progress.w0002 = word(3, { nextTick: 50 });
  assert.ok(E.isPutOff(st.progress.w0001, NOW), "exactly an hour ahead: put off");
  assert.equal((E.next(st, ctx(order, { now: NOW })) as Picked).id, "w0002");
  st.last = null;
  st.progress.w0001.snoozedUntilMs = NOW + E.SNOOZE_MS + 1;
  assert.ok(!E.isPutOff(st.progress.w0001, NOW) && E.isActive(st.progress.w0001, NOW));
  assert.equal((E.next(st, ctx(order, { now: NOW })) as Picked).id, "w0001", "further ahead: back in the queue");
  st.progress.w0001.snoozedUntilMs = NOW + 400 * 864e5;
  assert.equal(E.queueSummary(st, order, TODAY, null, NOW).active, 2);
});

test("put off: not counted towards REVIEW_ROOM, so a due word wakes; a put-off word is not in the queue summary", () => {
  const order = ids(E.REVIEW_ROOM + 1);
  const make = (): Learn => {
    const st: Learn = { tick: 0, last: null, progress: {} };
    for (const id of order.slice(0, E.REVIEW_ROOM)) st.progress[id] = word(5, { nextTick: 50 });
    st.progress[order[E.REVIEW_ROOM]!] = word(5, { intervalDays: 2, due: TODAY, ...memory(ago(2)) });
    return st;
  };
  assert.equal(E.wake(make(), TODAY, order, null, NOW), 0, "the review room is full");
  const st = make();
  E.snooze(st, order[0]!, NOW);
  const q = E.queueSummary(st, order, TODAY, null, NOW);
  assert.deepEqual([q.steps[5], q.active, q.due], [E.REVIEW_ROOM - 1, E.REVIEW_ROOM - 1, 1]);
  assert.equal(E.queueSummary(st, order, TODAY, null, LATER).active, E.REVIEW_ROOM, "back after the hour");
  assert.equal(E.wake(st, TODAY, order, null, NOW), 1, "one put off: one wakes");
  assert.equal(st.progress[order[E.REVIEW_ROOM]!]!.due, null);
});

test("put off: RANDOM skips it", () => {
  const order = ids(3);
  const st: Learn = { tick: 0, last: null, progress: {} };
  st.progress.w0001 = word(5, { intervalDays: 3, due: E.addDays(TODAY, 3), ...memory(TODAY) });
  st.progress.w0002 = word(5, { intervalDays: 2, ...memory(ago(2)), snoozedUntilMs: LATER }); // in its review, put off
  const c = ctx(order, { rng: E.seeded(5), now: NOW });
  for (let i = 0; i < 40; i++) assert.equal(E.randomNext(st, c).id, "w0001");
  const both = new Set(Array.from({ length: 40 }, () => E.randomNext(st, { ...c, now: LATER }).id));
  assert.deepEqual([...both].sort(), ["w0001", "w0002"], "after the hour it is drawn again");
  delete st.progress.w0001;
  assert.equal(E.randomNext(st, c).done, true, "the only learned word put off: nothing to ask");
});

test("put off: an answer (any kind) or a mark removes sn", () => {
  const on = (e: WordState) => ({ tick: 10, last: null, progress: { a: { ...e, snoozedUntilMs: LATER } } }) as Learn;
  const right = on(word(2));
  E.answer(right, "a", "2", true, ctx(["a"], { now: NOW }));
  assert.equal("snoozedUntilMs" in right.progress.a!, false, "a right answer");
  const wrong = on(word(2));
  E.answer(wrong, "a", "2", false, ctx(["a"], { now: NOW }));
  assert.equal("snoozedUntilMs" in wrong.progress.a!, false, "a wrong answer");
  const forms = on(word(5));
  E.answerSlot(forms, "a", false, ctx(["a"], { now: NOW, track: () => "forms" }));
  assert.equal("snoozedUntilMs" in forms.progress.a!, false, "a question of a sitting");
  const random = on(word(5, { intervalDays: 3, ...memory(ago(3)) }));
  E.randomAnswer(random, "a", true, ctx(["a"], { now: NOW }));
  assert.equal("snoozedUntilMs" in random.progress.a!, false, "a RANDOM answer");
  const known = on(word(1));
  const res = E.markLearned(known, "a", TODAY, "word", { order: ["a"], now: NOW });
  assert.equal("snoozedUntilMs" in known.progress.a!, false, '"I know this"');
  E.undoWord(known, "a", res.prev);
  assert.equal(known.progress.a!.snoozedUntilMs, LATER, "its undo puts it back");
  // a young word marked while put off held no place in the queue: nothing replaces it; once the hour is over it did
  const order = ["a", "b"];
  const offNow = on(word(1));
  assert.equal(E.markLearned(offNow, "a", TODAY, "word", { order, now: NOW }).added, null);
  const over = on(word(1));
  assert.equal(E.markLearned(over, "a", TODAY, "word", { order, now: LATER }).added, "b");
  const placed = on(word(1));
  E.placeAt(placed, "a", 3);
  assert.equal("snoozedUntilMs" in placed.progress.a!, false, "debug: a word put at a level comes next");
});

// The card's last answers `wr` (DESIGN 17): "W" wrong, "R" right, oldest first.
const answers = (seq: string, e: WordState = word(1)): WordState => {
  for (const x of seq) E.noteAnswer(e, x === "W");
  return e;
};

test("last answers: wr shifts in each answer at bit 0 and keeps the last SNOOZE_WINDOW", () => {
  assert.equal(E.SNOOZE_AFTER, 3);
  assert.equal(E.SNOOZE_WINDOW, 7);
  assert.equal(E.shiftWrong(0, true), 1);
  assert.equal(E.shiftWrong(0, false), 0);
  assert.equal(E.shiftWrong(0b101, true), 0b1011, "the latest answer in bit 0");
  assert.equal(E.shiftWrong(0b101, false), 0b1010);
  assert.equal(E.shiftWrong(127, false), 126, "the oldest of seven drops out");
  assert.equal(E.shiftWrong(0b1000000, false), 0, "a wrong answer eight answers back is gone");
  assert.equal(answers("WRWW").recentWrongBits, 0b1011);
  assert.equal(answers("WWWWWWWWWW").recentWrongBits, 127, "never more than seven bits");
  assert.deepEqual([0, 1, 0b1011, 127, 128, 0b10000011].map(E.wrongOfLast), [0, 1, 3, 7, 0, 2]);
  assert.equal(E.wrongOfLast(undefined), 0, "absent is 0");
});

test("last answers: the card may be put off with SNOOZE_AFTER wrong of its last SNOOZE_WINDOW, in any order", () => {
  assert.equal(E.mayPutOff(answers("WRWW")), true, "W R W W");
  assert.equal(E.mayPutOff(answers("WRRRRRW")), false, "two wrong of seven");
  assert.equal(E.mayPutOff(answers("WRRRRRWW")), false, "the first W is eight answers back: two of the last seven");
  assert.equal(E.mayPutOff(answers("WRRRRRRWW")), false, "W R R R R R R W W: only the last seven count");
  assert.equal(E.mayPutOff(answers("WRRRRWW")), true, "three of exactly seven");
  assert.equal(E.mayPutOff(answers("WW")), false, "two wrong never");
  assert.equal(E.mayPutOff(answers("WWR")), false);
  assert.equal(E.mayPutOff(answers("WWW")), true);
  assert.equal(E.mayPutOff(answers("WWWR")), true, "after a right answer the three are still among the last seven");
  assert.equal(E.mayPutOff(null) || E.mayPutOff(undefined) || E.mayPutOff(word(1)), false);
});

test("last answers: wr is absent when 0 and read by nothing of the schedule", () => {
  const e = answers("W");
  assert.equal(e.recentWrongBits, 1);
  answers("RRRRRR", e);
  assert.equal(e.recentWrongBits, 64);
  answers("R", e);
  assert.equal("recentWrongBits" in e, false, "seven right answers: removed");
  // the same answers with and without wr give the same state otherwise
  const order = ids(3);
  const plain: Learn = { tick: 5, last: null, progress: { w0001: word(2), w0002: word(3, { nextTick: 9 }) } };
  const marked = structuredClone(plain);
  marked.progress.w0001!.recentWrongBits = 0b1011;
  for (const st of [plain, marked]) {
    E.answer(st, "w0001", "2", false, ctx(order, { rng: E.seeded(4) }));
    E.answer(st, "w0001", "1", true, ctx(order, { rng: E.seeded(4) }));
  }
  delete marked.progress.w0001!.recentWrongBits;
  assert.deepEqual(marked, plain);
  assert.deepEqual(E.queueSummary(marked, order, TODAY, null, 0), E.queueSummary(plain, order, TODAY, null, 0));
});

test('last answers: putting off and "I know this" clear wr; their undo gives it back; reset takes it with the state', () => {
  const st: Learn = {
    tick: 10,
    last: null,
    progress: { a: word(2, { recentWrongBits: 0b1011 }), b: word(1, { recentWrongBits: 7 }) },
  };
  const prev = E.snooze(st, "a", NOW)!;
  assert.equal("recentWrongBits" in st.progress.a!, false, "put off: wr removed");
  assert.equal(prev.recentWrongBits, 0b1011);
  E.undoWord(st, "a", prev);
  assert.equal(st.progress.a!.recentWrongBits, 0b1011, "the undo restores it");
  const known = E.markLearned(st, "a", TODAY, "word", { now: NOW });
  assert.equal("recentWrongBits" in st.progress.a!, false, '"I know this": wr removed');
  E.undoWord(st, "a", known.prev);
  assert.equal(st.progress.a!.recentWrongBits, 0b1011, "its undo restores it");
  const saved = E.resetWord(st, "b");
  assert.equal(st.progress.b, undefined, '"Learn again": the state is gone, wr with it');
  E.restoreWord(st, "b", saved);
  assert.equal(st.progress.b!.recentWrongBits, 7);
  // RANDOM's answers leave it
  const r: Learn = {
    tick: 0,
    last: null,
    progress: { c: word(5, { intervalDays: 3, ...memory(ago(3)), recentWrongBits: 5 }) },
  };
  E.randomAnswer(r, "c", false, ctx(["c"]));
  E.randomAnswer(r, "c", true, ctx(["c"]));
  assert.equal(r.progress.c!.recentWrongBits, 5, "RANDOM does not touch wr");
});

/* ---------------- sentence cards (DESIGN 15.2) ---------------- */

// A sentence card in an engine state: track() says which ids are sentences ("s").
const SCTX = (order: readonly string[], extra: Partial<E.EngineCtx> = {}) =>
  ctx(order, { track: (id: string): E.Track => (id.startsWith("s") ? "sentence" : "word"), ...extra });

test("sentence: steps 0–5, one exercise each (card, choice, order, blanks, hints, the whole sentence)", () => {
  assert.deepEqual(E.TRACKS.sentence.steps, [0, 1, 2, 3, 4, 5]);
  assert.equal(E.reviewOf("sentence"), 5);
  const rng = E.seeded(3);
  const asked = [0, 1, 2, 3, 4, 5].map((s) => E.exerciseFor(word(s), rng, "sentence"));
  assert.deepEqual(asked, ["0", "sc", "so", "sg", "sh", "sw"]);
  for (let i = 0; i < 20; i++)
    assert.equal(
      E.exerciseFor(word(5, { intervalDays: 4, ...memory(ago(4)) }), rng, "sentence"),
      "sw",
      "a review asks sw",
    );
  assert.equal(E.isFormsTrack("sentence"), false);
});

test("every path names the exercise of its last step: a form in a sentence, the whole sentence, or a word's 5 and 5a", () => {
  const last = Object.fromEntries(Object.entries(E.TRACKS).map(([k, T]) => [k, T.reviewEx]));
  assert.deepEqual(last, {
    word: null,
    forms: "fs",
    formsRegular: "fs",
    sentence: "sw",
    past: "fs",
    pastRegular: "fs",
  });
  const tracks = Object.keys(E.TRACKS) as E.Track[];
  assert.deepEqual(
    tracks.filter((t) => E.isFormsTrack(t)),
    ["forms", "formsRegular", "past", "pastRegular"],
  );
});

test("sentence: its level is its step, 0–5 in the six buckets", () => {
  for (const s of [0, 1, 2, 3, 4, 5]) assert.deepEqual(E.levelOf("sentence", s), { label: String(s), bucket: s });
  assert.deepEqual(E.levelOf("sentence", 7), { label: "5", bucket: 5 }, "beyond the last step: the last level");
});

test("sentence: right answers go up a step; the second wrong answer at a step goes one down", () => {
  const st = { tick: 10, last: null, progress: { s1: word(0) } };
  const exs: ExerciseId[] = ["0", "sc", "so", "sg"];
  for (const [s, ex] of exs.entries()) {
    const r = E.answer(st, "s1", ex, true, SCTX(["s1"]));
    assert.deepEqual([st.progress.s1.step, st.progress.s1.mistakes, r.entered], [s + 1, 0, false]);
  }
  let r = E.answer(st, "s1", "sh", false, SCTX(["s1"]));
  assert.deepEqual([st.progress.s1.step, st.progress.s1.mistakes, r.dropped], [4, 1, false]);
  r = E.answer(st, "s1", "sh", false, SCTX(["s1"]));
  assert.deepEqual([st.progress.s1.step, st.progress.s1.mistakes, r.dropped], [3, 0, true], "DROP_AFTER = 2");
  E.answer(st, "s1", "sg", true, SCTX(["s1"]));
  st.progress.s1.reviewBits = 1; // nothing left over from before
  r = E.answer(st, "s1", "sh", true, SCTX(["s1"]));
  assert.deepEqual(
    [st.progress.s1.step, st.progress.s1.reviewBits, st.progress.s1.clean, r.entered],
    [5, 0, true, true],
  );
});

test("sentence: one right answer at step 5 learns it and rests it; a review is one sw (14.3)", () => {
  const st = { tick: 0, last: null, progress: { s1: word(5, { answers: 6 }) } };
  let r = E.answer(st, "s1", "sw", true, SCTX(["s1"]));
  const e = st.progress.s1;
  const first = FSRS.first("good");
  assert.deepEqual(
    [r.completed, e.reviewBits, e.mistakes, e.clean, e.stability, e.lastReviewDay],
    ["first", 0, 0, true, r4(first.S), TODAY],
  );
  assert.ok(e.intervalDays >= 1 && E.isResting(e, TODAY));
  // a waking: the review is one sw; right at once grows the rest
  E.wake(st, e.due!, ["s1"], SCTX(["s1"]).track ?? null, 0);
  assert.deepEqual([e.step, e.reviewBits, e.due, e.clean], [5, 0, null, true]);
  const day = E.addDays(TODAY, e.intervalDays);
  assert.equal((E.next(st, SCTX(["s1"], { today: day })) as Picked).ex, "sw");
  r = E.answer(st, "s1", "sw", true, SCTX(["s1"], { today: day }));
  assert.equal(r.completed, "later");
  assert.ok(e.intervalDays > 1 && e.due !== null);
});

test("sentence: two wrong answers in a review drop it to step 4 (hints), learned again with one sw", () => {
  const lr = ago(5);
  const st = {
    tick: 0,
    last: null,
    progress: { s1: word(5, { intervalDays: 5, stability: 12.5, difficulty: 3, lastReviewDay: lr }) },
  };
  E.answer(st, "s1", "sw", false, SCTX(["s1"]));
  const r = E.answer(st, "s1", "sw", false, SCTX(["s1"]));
  const e = st.progress.s1;
  assert.deepEqual([r.dropped, e.step, e.intervalDays, e.reviewBits], [true, 4, 0, 0]);
  assert.equal(E.exerciseFor(e, E.seeded(1), "sentence"), "sh");
  E.answer(st, "s1", "sh", true, SCTX(["s1"]));
  assert.equal(E.answer(st, "s1", "sw", true, SCTX(["s1"])).completed, "later");
});

test("sentence: RANDOM asks sw; a mistake sends it back to step 5; 'I know this' rests it at step 5", () => {
  const st = {
    tick: 3,
    last: null,
    progress: { s1: word(5, { intervalDays: 3, due: E.addDays(TODAY, 2), ...memory(ago(1)) }) },
  };
  for (let i = 0; i < 20; i++)
    assert.deepEqual(E.randomNext(st, SCTX(["s1"], { rng: E.seeded(i) })), { id: "s1", ex: "sw" });
  E.randomAnswer(st, "s1", false, { rng: E.seeded(1), track: SCTX([]).track, today: TODAY });
  assert.deepEqual(
    [st.progress.s1.step, st.progress.s1.due, st.progress.s1.reviewBits, st.progress.s1.clean],
    [5, null, 0, false],
  );
  const st2: Learn = { tick: 0, last: null, progress: {} };
  E.markLearned(st2, "s2", TODAY, "sentence");
  assert.deepEqual(
    [st2.progress.s2!.step, st2.progress.s2!.reviewBits, st2.progress.s2!.intervalDays >= 1],
    [5, 0, true],
  );
});

test("sentence: a stored state from another path is fitted (a step 6 or 7 of a verb, review counts and bits)", () => {
  // [stored, s, p, f]: a step lowered onto the path starts its mistakes again; a step kept keeps them
  const cases: [Partial<ReturnType<typeof word>>, number, number, number][] = [
    [{ step: 7, reviewBits: 1 }, 5, 0, 0],
    [{ step: 6, reviewBits: 0, mistakes: 2 }, 5, 0, 0],
    [{ step: 7, reviewBits: 1, mistakes: 1 }, 5, 0, 0],
    [{ step: 5, reviewBits: 3 }, 5, 0, 0],
    [{ step: 5, reviewBits: 2 }, 5, 0, 0],
    [{ step: 5, reviewBits: 1, mistakes: 1 }, 5, 0, 1],
    [{ step: 3, reviewBits: 0, mistakes: 1 }, 3, 0, 1],
  ];
  for (const [state, s, p, f] of cases) {
    const e = E.fit(word(state.step!, state), "sentence");
    assert.deepEqual([e.step, e.reviewBits, e.mistakes], [s, p, f], JSON.stringify(state));
  }
  // next() fits it before it asks: a verb's step 7 turned into a sentence asks sw
  const st = { tick: 5, last: null, progress: { s1: word(7, { nextTick: 0 }) } };
  assert.deepEqual([(E.next(st, SCTX(["s1"])) as Picked).ex, st.progress.s1.step], ["sw", 5]);
});

test("sentence: counted in the queue summary by its level", () => {
  const st = { tick: 0, last: null, progress: { s1: word(2), s2: word(5), s3: word(7) } };
  assert.deepEqual(E.queueSummary(st, ["s1", "s2", "s3"], TODAY, SCTX([]).track ?? null, 0).steps, [0, 0, 1, 0, 0, 2]);
});
