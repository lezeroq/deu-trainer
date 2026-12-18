// Statistics (src/domain/stats.ts): time between interactions, the day's counts, streaks and the calendar.
// Usage: node --import ./tools/ts-register.mjs --test tools/domain/stats.test.ts   (or `make test`)
process.env.TZ = "Europe/Berlin"; // the dates below cross the summer and winter time switches

import assert from "node:assert/strict";
import test from "node:test";
import * as E from "../../src/domain/engine.ts";
import * as ST from "../../src/domain/stats.ts";
import type { Days } from "../../src/domain/types.ts";
import { TODAY } from "../test-helpers.ts";

/* ---------------- statistics ---------------- */

test("time counts only between interactions at most 60 s apart", () => {
  assert.equal(ST.activeGap(0, 5000), 0, "no previous interaction");
  assert.equal(ST.activeGap(1000, 31000), 30000);
  assert.equal(ST.activeGap(1000, 61000), 60000);
  assert.equal(ST.activeGap(1000, 61001), 0);
  const days: Days = {};
  ST.addTime(days, TODAY, 30000);
  ST.addTime(days, TODAY, 0);
  assert.equal(days[TODAY]!.timeMs, 30000);
});

test("'I know this' counts a learned word, not an exercise; its undo takes it back", () => {
  const days: Days = { [TODAY]: { ...ST.emptyDay(), timeMs: 5000, exercises: 3, ok: 2, learned: 1 } };
  ST.countMarked(days, TODAY, 1);
  assert.deepEqual(days[TODAY], { timeMs: 5000, exercises: 3, ok: 2, new: 0, learned: 2, reviewed: 0 });
  ST.countMarked(days, TODAY, -1);
  assert.deepEqual(days[TODAY], { timeMs: 5000, exercises: 3, ok: 2, new: 0, learned: 1, reviewed: 0 });
  ST.countMarked(days, "2026-03-28", 1);
  assert.equal(days["2026-03-28"]!.learned, 1);
  // a word never answered is a new word started, too (DESIGN 21); its undo takes both back
  ST.countMarked(days, TODAY, 1, true);
  assert.deepEqual(days[TODAY], { timeMs: 5000, exercises: 3, ok: 2, new: 1, learned: 2, reviewed: 0 });
  ST.countMarked(days, TODAY, -1, true);
  assert.deepEqual(days[TODAY], { timeMs: 5000, exercises: 3, ok: 2, new: 0, learned: 1, reviewed: 0 });
});

test("countAnswer records exercises, correct answers, new, learned and reviewed words", () => {
  const days: Days = {};
  ST.countAnswer(days, TODAY, true, { isNew: true });
  ST.countAnswer(days, TODAY, false, {});
  ST.countAnswer(days, TODAY, true, { completed: "first" });
  ST.countAnswer(days, TODAY, true, { completed: "later" });
  assert.deepEqual(days[TODAY], { timeMs: 0, exercises: 4, ok: 3, new: 1, learned: 1, reviewed: 1 });
});

test("streaks: current ends today or yesterday; longest over the whole history, across a month end", () => {
  const d = (exercises: number) => ({ ...ST.emptyDay(), exercises });
  const days: Days = {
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
  const sh = (learned: number, reviewed: number, ms = 0, ex = 0) =>
    ST.shade({ ...ST.emptyDay(), learned, reviewed, timeMs: ms, exercises: ex });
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
  const last = cal[25]!;
  assert.equal(last.monday, "2026-03-23");
  assert.deepEqual(last.days[4], { day: TODAY, shade: 3, today: true }, "Friday 27 March");
  assert.deepEqual(last.days.slice(5), [null, null]);
  assert.equal(cal[0]!.monday, E.addDays("2026-03-23", -175));
  const allDays = cal.flatMap((c) => c.days.filter(Boolean).map((x) => x!.day));
  assert.equal(new Set(allDays).size, allDays.length, "no day twice over the time switches");
  assert.equal(E.daysBetween(allDays[0]!, allDays.at(-1)!), allDays.length - 1, "no day missing");
});
