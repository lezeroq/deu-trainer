// The stored records with their short keys (localStorage "da1:v2:*", a backup) and the same records with the names
// the code uses (src/domain/types.ts): decode after reading and checking, encode before writing or exporting.
// A record keeps its keys in their order and only they are renamed: an absent optional field stays absent, and a
// record saved again is the same JSON, byte for byte. A key that is not in a table passes as it is.
import type {
  DayStats,
  Days,
  DrillRecord,
  Drills,
  Learn,
  StoredDayStats,
  StoredDrillRecord,
  StoredLearn,
  StoredWordState,
  WordState,
} from "../domain/types.ts";

// stored key -> name in code
const WORD_NAMES = {
  s: "step",
  f: "mistakes",
  at: "nextTick",
  p: "reviewBits",
  iv: "intervalDays",
  due: "due",
  clean: "clean",
  n: "answers",
  w: "wrongAnswers",
  t: "lastAnswerMs",
  st: "stability",
  df: "difficulty",
  lr: "lastReviewDay",
  sn: "snoozedUntilMs",
  wr: "recentWrongBits",
} as const satisfies { [K in keyof StoredWordState]-?: keyof WordState };
const DAY_NAMES = {
  ms: "timeMs",
  ex: "exercises",
  ok: "ok",
  new: "new",
  learned: "learned",
  reviewed: "reviewed",
} as const satisfies { [K in keyof StoredDayStats]: keyof DayStats };
const DRILL_NAMES = {
  n: "answers",
  w: "wrongAnswers",
  d: "lastDay",
  x: "lastWrong",
} as const satisfies { [K in keyof StoredDrillRecord]: keyof DrillRecord };

type Names = Readonly<Record<string, string>>;
const inverse = (names: Names): Names => Object.fromEntries(Object.entries(names).map(([k, v]) => [v, k]));
const WORD_KEYS = inverse(WORD_NAMES);
const DAY_KEYS = inverse(DAY_NAMES);
const DRILL_KEYS = inverse(DRILL_NAMES);

// `obj` with each key that is in `names` renamed, in the same order.
const renamed = <T>(obj: object, names: Names): T =>
  Object.fromEntries(Object.entries(obj).map(([k, v]) => [Object.hasOwn(names, k) ? names[k]! : k, v])) as T;
const eachOf = <A, B>(rec: Record<string, A>, f: (a: A) => B): Record<string, B> =>
  Object.fromEntries(Object.entries(rec).map(([k, v]) => [k, f(v)]));

export const decodeWord = (e: StoredWordState): WordState => renamed(e, WORD_NAMES);
export const encodeWord = (e: WordState): StoredWordState => renamed(e, WORD_KEYS);

export const decodeLearn = (l: StoredLearn): Learn => ({ ...l, progress: eachOf(l.progress, decodeWord) });
export const encodeLearn = (l: Learn): StoredLearn => ({ ...l, progress: eachOf(l.progress, encodeWord) });

export const decodeDays = (days: Record<string, StoredDayStats>): Days =>
  eachOf(days, (d) => renamed<DayStats>(d, DAY_NAMES));
export const encodeDays = (days: Days): Record<string, StoredDayStats> =>
  eachOf(days, (d) => renamed<StoredDayStats>(d, DAY_KEYS));

export const decodeDrills = (drills: Record<string, Record<string, StoredDrillRecord>>): Drills =>
  eachOf(drills, (recs) => eachOf(recs, (r) => renamed<DrillRecord>(r, DRILL_NAMES)));
export const encodeDrills = (drills: Drills): Record<string, Record<string, StoredDrillRecord>> =>
  eachOf(drills, (recs) => eachOf(recs, (r) => renamed<StoredDrillRecord>(r, DRILL_KEYS)));
