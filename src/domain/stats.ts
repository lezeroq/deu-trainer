// Statistics per day (DESIGN section 8). Pure: the caller passes the days object and "today".
//
// days["YYYY-MM-DD"] = { timeMs, exercises, ok, new, learned, reviewed }   (stored as { ms, ex, ... })
//   timeMs         active time in milliseconds
//   exercises, ok  exercises answered, correct answers
//   new       new words started
//   learned   words that completed the review stage for the first time
//   reviewed  words that completed a later review
import { addDays, daysBetween } from "./engine.ts";
import type { DayStats, Days } from "./types.ts";

// What countAnswer reads of an answer: engine answer()'s outcome, or { } (RANDOM, a drill).
export interface Counted {
  isNew?: boolean;
  completed?: "first" | "later" | null;
}
// A square of the calendar (calendar), and a column of seven of them.
export interface CalendarDay {
  day: string;
  shade: number;
  today: boolean;
}
export interface CalendarWeek {
  monday: string;
  days: (CalendarDay | null)[];
}

export const IDLE_MS = 60_000; // a pause longer than this without interaction is not counted
export const CAL_WEEKS = 26;

export const emptyDay = (): DayStats => ({ timeMs: 0, exercises: 0, ok: 0, new: 0, learned: 0, reviewed: 0 });

export function dayOf(days: Days, day: string): DayStats {
  if (!days[day]) days[day] = emptyDay();
  return days[day];
}

// Counts one answered exercise. `res` is what engine.answer() returned (or { } for RANDOM).
export function countAnswer(days: Days, day: string, correct: boolean, res: Counted = {}): DayStats {
  const d = dayOf(days, day);
  d.exercises += 1;
  if (correct) d.ok += 1;
  if (res.isNew) d.new += 1;
  if (res.completed === "first") d.learned += 1;
  if (res.completed === "later") d.reviewed += 1;
  return d;
}

// "I know this": a learned word without an exercise (n = +1), or its undo (n = -1); `isNew` a word never answered
// before, which also counts as a new word started on that day (DESIGN 21).
export function countMarked(days: Days, day: string, n: number, isNew = false): DayStats {
  const d = dayOf(days, day);
  d.learned = Math.max(0, d.learned + n);
  if (isNew) d.new = Math.max(0, d.new + n);
  return d;
}

// Time between two interactions counts in full when the pause was at most IDLE_MS, otherwise not at all.
// `prev` 0: no interaction yet.
export function activeGap(prev: number, now: number): number {
  if (!prev || now <= prev) return 0;
  const gap = now - prev;
  return gap <= IDLE_MS ? gap : 0;
}

export function addTime(days: Days, day: string, ms: number): void {
  if (ms > 0) dayOf(days, day).timeMs += ms;
}

const isActive = (d: DayStats | null | undefined): boolean => !!d && (d.exercises > 0 || d.timeMs > 0);

// Current streak (ending today, or yesterday if nothing was done today yet) and longest streak of days with
// at least one exercise.
export function streaks(days: Days, today: string): { current: number; longest: number } {
  const active = Object.keys(days)
    .filter((k) => days[k]!.exercises > 0)
    .sort();
  let longest = 0,
    run = 0,
    prev: string | null = null;
  for (const d of active) {
    run = prev && daysBetween(prev, d) === 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = d;
  }
  let current = 0;
  // a day without statistics: `undefined > 0` is false
  let d = (days[today]?.exercises as number) > 0 ? today : addDays(today, -1);
  while ((days[d]?.exercises as number) > 0) {
    current++;
    d = addDays(d, -1);
  }
  return { current, longest };
}

export function totals(days: Days): DayStats {
  const t = emptyDay();
  for (const d of Object.values(days)) for (const k of Object.keys(t) as (keyof DayStats)[]) t[k] += d[k] || 0;
  return t;
}

// Shade 0..4 of a calendar square: by words learned + reviewed (0, 1–4, 5–9, 10–19, 20+); a day with
// time or exercises but no completed word gets the lightest shade.
export function shade(d: DayStats | null | undefined): number {
  if (!d) return 0;
  const n = (d.learned || 0) + (d.reviewed || 0);
  if (n >= 20) return 4;
  if (n >= 10) return 3;
  if (n >= 5) return 2;
  if (n >= 1) return 1;
  return isActive(d) ? 1 : 0;
}

// Monday (0) .. Sunday (6) of a "YYYY-MM-DD" day.
export function weekday(day: string): number {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

// The calendar grid: `weeks` columns, Monday first, the last one holding today; days after today are null.
// Returns [{ monday, days: [{ day, shade, today } | null × 7] }].
export function calendar(days: Days, today: string, weeks = CAL_WEEKS): CalendarWeek[] {
  const thisMonday = addDays(today, -weekday(today));
  const cols: CalendarWeek[] = [];
  for (let w = weeks - 1; w >= 0; w--) {
    const monday = addDays(thisMonday, -7 * w);
    const col: CalendarWeek = { monday, days: [] };
    for (let i = 0; i < 7; i++) {
      const day = addDays(monday, i);
      col.days.push(day > today ? null : { day, shade: shade(days[day]), today: day === today });
    }
    cols.push(col);
  }
  return cols;
}
