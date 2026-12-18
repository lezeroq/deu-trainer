// Skills (DESIGN 24): what the app checked explicitly, by drill topic, over the last days: the article (a drill's
// article exercise; the article picked at levels 3, 4 and 5a) and a verb's form (a drill's form; a slot of a sitting).
// Pure: no DOM, storage or clock; the day and the time come in.
//
// The stored part `skills` (src/data/store.ts), stored as it is held: topic id -> { days, last }
//   days  "YYYY-MM-DD" -> { n, ok }: the first graded answers of that day (one per item and run) and the right ones
//   last  item key (as the topic's drill items: drills.ts) -> { d, t, x }: the item's latest graded answer, its day,
//         time (ms) and x = 1 when it was wrong; every graded answer writes it, a retry's too
// Both keep KEEP_DAYS days: older entries go when an answer is noted, so the part stays small.
import { addDays } from "./engine.ts";
import { isUid } from "./sets.ts";
import type { DrillItem, Topic } from "./drills.ts";

export interface SkillDay {
  n: number; // at least 1
  ok: number; // at most n
}
export interface SkillLast {
  d: string;
  t: number;
  x: 0 | 1;
}
export interface SkillRecord {
  days: Record<string, SkillDay>;
  last: Record<string, SkillLast>;
}
export type Skills = Record<string, SkillRecord>;

export const WINDOW = 7; // the days counted: today and the six before it
export const KEEP_DAYS = 14; // the days kept
export const ROW_MIN = 10; // first answers in the window before a skill's accuracy is shown
export const ROW_WORDS = 3; // ... and distinct words
export const PRACTICE_MIN = 3; // items last answered wrong before Home offers them as a drill
export const PRACTICE_MAX = 10; // the most recent of them that the drill asks
export const ROWS_MAX = 3; // rows on Home

/* ---------------- an answer ---------------- */

// One graded answer of `key` in `topic`: `first` the first of that item in its run (it counts in the day), always
// the item's latest answer. Entries older than KEEP_DAYS days before `day` go.
export function note(
  skills: Skills,
  topic: string,
  key: string,
  correct: boolean,
  first: boolean,
  day: string,
  now: number,
): void {
  const r = (skills[topic] ??= { days: {}, last: {} });
  if (first) {
    const d = (r.days[day] ??= { n: 0, ok: 0 });
    d.n += 1;
    if (correct) d.ok += 1;
  }
  r.last[key] = { d: day, t: now, x: correct ? 0 : 1 };
  prune(skills, day);
}

// Drops the days and latest answers older than KEEP_DAYS days before `today`.
export function prune(skills: Skills, today: string): void {
  const from = addDays(today, 1 - KEEP_DAYS);
  for (const r of Object.values(skills)) {
    for (const d of Object.keys(r.days)) if (d < from) delete r.days[d];
    for (const [k, l] of Object.entries(r.last)) if (l.d < from) delete r.last[k];
  }
}

/* ---------------- the window ---------------- */

// A topic over the window: first answers and right ones (summed over the days, never an average of days), the distinct
// words answered, the accuracy in whole per cent once there are ROW_MIN answers of ROW_WORDS words (else null), and
// `missed`: the topic's items (the enabled, learned words: drills.ts) whose latest answer, in the window, was wrong,
// the most recent first.
export interface SkillWeek {
  id: string;
  attempts: number;
  correct: number;
  words: number;
  pct: number | null;
  missed: DrillItem[];
}

export function weekOf(skills: Skills, topic: Topic, items: readonly DrillItem[], today: string): SkillWeek {
  const from = addDays(today, 1 - WINDOW);
  const inWindow = (d: string): boolean => d >= from && d <= today;
  const r = skills[topic.id] ?? { days: {}, last: {} };
  let attempts = 0,
    correct = 0;
  for (const [d, x] of Object.entries(r.days))
    if (inWindow(d)) {
      attempts += x.n;
      correct += x.ok;
    }
  const words = new Set(
    Object.entries(r.last)
      .filter(([, l]) => inWindow(l.d))
      .map(([k]) => topic.wordOf(k)),
  ).size;
  const missed = items
    .filter((it) => r.last[it.key]?.x === 1 && inWindow(r.last[it.key]!.d))
    .sort((a, b) => r.last[b.key]!.t - r.last[a.key]!.t);
  const pct = attempts >= ROW_MIN && words >= ROW_WORDS ? Math.round((correct / attempts) * 100) : null;
  return { id: topic.id, attempts, correct, words, pct, missed };
}

// Home's part (DESIGN 24): the topics with an accuracy (at most ROWS_MAX, in registry order) and the practice offered:
// the one of them with the lowest accuracy (the first on a tie) among those with PRACTICE_MIN items missed, with its
// PRACTICE_MAX most recent.
export interface TodayView {
  rows: SkillWeek[];
  practice: { id: string; keys: string[] } | null;
}

export function todayOf(weeks: readonly SkillWeek[]): TodayView {
  const rows = weeks.filter((w) => w.pct !== null).slice(0, ROWS_MAX);
  let best: SkillWeek | null = null;
  for (const w of rows) if (w.missed.length >= PRACTICE_MIN && (!best || w.pct! < best.pct!)) best = w;
  return {
    rows,
    practice: best && { id: best.id, keys: best.missed.slice(0, PRACTICE_MAX).map((it) => it.key) },
  };
}

/* ---------------- stored ---------------- */

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const isCount = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const sameKeys = (v: Record<string, unknown>, keys: readonly string[]): boolean =>
  Object.keys(v).length === keys.length && keys.every((k) => k in v);

export const isDayKey = (d: string): boolean => DAY_RE.test(d);
// A topic id (drills' and skills'), and an item key: a progress key, for some topics plus "|" and a part of the word
// (forms: the slot). A word id may hold "|", so the part is what follows the last one. checkBackup uses both.
const TOPIC_RE = /^[a-z0-9-]+$/;
export const topicIdOk = (id: string): boolean => TOPIC_RE.test(id);
export const itemKeyOk = (key: string): boolean => {
  const i = key.lastIndexOf("|");
  return isUid(key) || (i > 0 && isUid(key.slice(0, i)) && TOPIC_RE.test(key.slice(i + 1)));
};
// A day's counts: written by an answer, so at least one.
export const skillDayOk = (v: unknown): v is SkillDay =>
  isObj(v) && sameKeys(v, ["n", "ok"]) && isCount(v.n) && v.n >= 1 && isCount(v.ok) && v.ok <= v.n;
export const skillLastOk = (v: unknown): v is SkillLast =>
  isObj(v) &&
  sameKeys(v, ["d", "t", "x"]) &&
  typeof v.d === "string" &&
  DAY_RE.test(v.d) &&
  isCount(v.t) &&
  (v.x === 0 || v.x === 1);

// The stored part as the app holds it, whatever storage gave: a topic, day or entry that is malformed is dropped, as
// is a topic id or item key that checkBackup refuses, so that an export always imports.
export function skillsOf(v: unknown): Skills {
  if (!isObj(v)) return {};
  const out: Skills = {};
  for (const [topic, r] of Object.entries(v)) {
    if (!isObj(r) || !topicIdOk(topic)) continue;
    const pick = <T>(o: unknown, ok: (k: string, x: unknown) => boolean): Record<string, T> =>
      isObj(o) ? (Object.fromEntries(Object.entries(o).filter(([k, x]) => ok(k, x))) as Record<string, T>) : {};
    out[topic] = {
      days: pick<SkillDay>(r.days, (k, x) => isDayKey(k) && skillDayOk(x)),
      last: pick<SkillLast>(r.last, (k, x) => itemKeyOk(k) && skillLastOk(x)),
    };
  }
  return out;
}
