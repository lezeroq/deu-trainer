// The learning engine (docs/design/DESIGN.md, sections 6 and 14): which word comes next and what an answer does
// to it.
// Pure logic: no DOM, no storage, no clock. Randomness comes from the `rng` passed in (Math.random in the app,
// a seeded generator in tests and in tools/simulate.mjs), "today" is a "YYYY-MM-DD" string.
//
// Engine state:  { tick, last, progress }
//   tick      global exercise counter, +1 for every answered exercise
//   last      id of the word answered last (never shown twice in a row if anything else can be shown)
//   progress  id -> word state (see fresh() below and DESIGN 6.1); a learned word also has stability, difficulty
//             and lastReviewDay (14.2)
// Context:       { order, today, rng, track, target }
//   order     ids of the enabled courses in learning order (rank); words outside it are ignored
//   track     id -> "word" | "forms" | "formsRegular" | "sentence" | "past" | "pastRegular": the path a word follows
//             (TRACKS below); absent: "word"
//   target    the chance of recall at which a rest ends (DESIGN 14.1, one of TARGETS); absent: TARGET
//   now       the clock (ms): an answer stores it in `lastAnswerMs` (absent: 0); the functions that read a word's
//             `snoozedUntilMs` (DESIGN 17: next, randomNext, wake, queueSummary, markLearned's replacement) require it
import type { ExerciseId } from "./exercises.ts";
import * as FS from "./fsrs.ts";
import type { Learn, Rng, WordState } from "./types.ts";

// The path a word follows (TRACKS).
export type Track = "word" | "forms" | "formsRegular" | "sentence" | "past" | "pastRegular";
// The path of a word by its id (the context's `track`).
export type TrackOf = (id: string) => Track;
// A path (TRACKS below).
export interface TrackDef {
  steps: number[];
  ex: (s: number) => ExerciseId;
  review: number;
  reviewEx: ExerciseId | null;
  sittings: number[];
  drop: (s: number) => number;
}
// The context (above) as the app passes it to every call; each call takes the fields it reads (a Pick of it).
export interface EngineCtx {
  order: readonly string[];
  today: string;
  rng: Rng;
  now?: number; // the clock (ms): the word's `lastAnswerMs` after an answer (absent: 0), the put-off words (DESIGN 17)
  track?: TrackOf | null;
  target?: number;
}
// A word state with a memory (hasMemory).
type Memorized = WordState & { stability: number; difficulty: number; lastReviewDay: string };
// What an answer did, for the statistics (answer, answerSlot).
export interface Outcome {
  isNew: boolean;
  entered: boolean;
  completed: "first" | "later" | null;
  dropped: boolean;
}
// The queue summary of the home screen (queueSummary).
export interface QueueSummary {
  fresh: number;
  steps: number[];
  due: number;
  resting: number;
  tomorrow: number;
  learned: number;
  mastered: number;
  active: number;
}

// Tuned with tools/simulate.mjs against the targets of DESIGN section 9.
export const LOW_WATER = 5; // introduce new words when fewer young words (steps 0–2) than this are active
export const MAX_ACTIVE = 31; // never introduce new words while this many words are active
export const REVIEW_ROOM = 8; // due words wake only while fewer review-stage words than this are active (14.7)
export const BATCH = 10; // new words introduced at once
export const GAP_OK: [number, number] = [8, 14]; // exercises until a word comes back after a correct answer
export const GAP_BAD: [number, number] = [20, 30]; // ... after a wrong answer
export const DROP_AFTER = 2; // wrong answers at one step that move a word one level down
export const MAX_IV = 180; // longest rest in days (DESIGN 14.1)
export const MATURE_IV = 21; // a word resting this many days or more is mastered (DESIGN 14.4)
export const TARGET = 0.95; // the chance of recall at which a rest ends, by default (DESIGN 14.1)
export const TARGETS = [0.95, 0.93, 0.9]; // the targets the learner can choose
export const REVIEW = 5; // the review stage (exercises 5 and 5a)
export const BIT_GAP = 1; // review stage: exercise 5 passed
export const BIT_RECALL = 2; // review stage: exercise 5a passed
export const SNOOZE_MS = 3_600_000; // how long a card put off is out of the queue (DESIGN 17): an hour
export const SNOOZE_AFTER = 3; // wrong answers of the card's last SNOOZE_WINDOW before it may be put off (DESIGN 17)
export const SNOOZE_WINDOW = 7; // the card's last judged answers that `recentWrongBits` keeps (DESIGN 17)

export const FORMS_DROP = 3; // mistakes (over the sittings of a step, or at step 7) that move a forms word down
export const FORMS_REVIEW = 7; // the last step of a forms word: form in a sentence, reviews

// The exercise of each step of a verb with forms before its last one (DESIGN 11.2): card, choice of the
// infinitive, vowels, letters, the infinitive typed, forms choice and forms typing of the irregular persons.
const FORMS_EX: Record<number, ExerciseId> = { 0: "0", 1: "1", 2: "2", 3: "3", 4: "5a", 5: "fc", 6: "ft" };
// The same for a past card (DESIGN 16.2): card, Präteritum choice, Perfekt choice, Präteritum typed, Perfekt
// typed, forms choice and forms typing of the irregular Präteritum persons.
const PAST_EX: Record<number, ExerciseId> = { 0: "0", 1: "pc", 2: "pp", 3: "pt", 4: "pf", 5: "fc", 6: "ft" };
const formsDrop = (s: number): number => ([5, 6, FORMS_REVIEW].includes(s) ? FORMS_DROP : DROP_AFTER);

export const SENTENCE_REVIEW: ExerciseId = "sw"; // a sentence's exercise at step 5: learning, reviews and RANDOM
// The exercise of each step of a sentence card before its last one (DESIGN 15.2): card, choice of the
// translation, word order, blanks, first-letter hints.
const SENTENCE_EX: readonly ExerciseId[] = ["0", "sc", "so", "sg", "sh"];

// The paths of a word (DESIGN 6 and 11.2). `steps`: the steps in order (a word goes up and down along them);
// `ex(s)`: the exercise of a step before the last; `review`: the last step (where a word is learned and where
// reviews happen); `reviewEx`: the one exercise of the last step, also in RANDOM (null: a word's two, 5 and 5a, whose
// bits `reviewBits` holds); `sittings`: steps that ask the irregular forms of a verb in one sitting (answerSlot /
// endSitting); `drop(s)`: wrong answers at a step that move the word one step down.
//   word          a word without forms: steps 0–5 (5 = exercises 5 and 5a)
//   forms         a verb with irregular forms: steps 0–7
//   formsRegular  a verb whose every form is regular: steps 0–4, then 7 (no sittings)
//   sentence      a sentence card (DESIGN 15): steps 0–5, one exercise each, 5 = the whole sentence typed (sw)
//   past          a past card (DESIGN 16) with irregular Präteritum persons: steps 0–7, the sittings and drops of
//                 "forms", its own exercises on steps 1–4
//   pastRegular   a past card whose every Präteritum person is regular: steps 0–4, then 7
// A forms word keeps the stored shape of a "word": `step` goes up to 7, and `reviewBits` is 0, since one right answer
// completes step 7 (no bits of exercises 5 and 5a); a past card's state is a forms word's. A sentence does the same at
// step 5.
export const TRACKS: Record<Track, TrackDef> = {
  word: {
    steps: [0, 1, 2, 3, 4, 5],
    ex: (s) => String(s) as ExerciseId,
    review: REVIEW,
    reviewEx: null,
    sittings: [],
    drop: () => DROP_AFTER,
  },
  forms: {
    steps: [0, 1, 2, 3, 4, 5, 6, 7],
    ex: (s) => FORMS_EX[s]!,
    review: FORMS_REVIEW,
    reviewEx: "fs",
    sittings: [5, 6],
    drop: formsDrop,
  },
  formsRegular: {
    steps: [0, 1, 2, 3, 4, 7],
    ex: (s) => FORMS_EX[s]!,
    review: FORMS_REVIEW,
    reviewEx: "fs",
    sittings: [],
    drop: formsDrop,
  },
  sentence: {
    steps: [0, 1, 2, 3, 4, 5],
    ex: (s) => SENTENCE_EX[s]!,
    review: REVIEW,
    reviewEx: SENTENCE_REVIEW,
    sittings: [],
    drop: () => DROP_AFTER,
  },
  past: {
    steps: [0, 1, 2, 3, 4, 5, 6, 7],
    ex: (s) => PAST_EX[s]!,
    review: FORMS_REVIEW,
    reviewEx: "fs",
    sittings: [5, 6],
    drop: formsDrop,
  },
  pastRegular: {
    steps: [0, 1, 2, 3, 4, 7],
    ex: (s) => PAST_EX[s]!,
    review: FORMS_REVIEW,
    reviewEx: "fs",
    sittings: [],
    drop: formsDrop,
  },
};
const trackOf = (ctx: Pick<EngineCtx, "track"> | null | undefined, id: string): Track =>
  ctx && typeof ctx.track === "function" && TRACKS[ctx.track(id)] ? ctx.track(id) : "word";
// A path with step 7 (a form in a sentence): a verb with forms, or a past card.
export const isFormsTrack = (track: Track): boolean => (TRACKS[track] || TRACKS.word).reviewEx === "fs";
export const reviewOf = (track: Track): number => (TRACKS[track] || TRACKS.word).review;
// The step after `s` on a path, and the one before (not below the first).
export function stepUp(track: Track, s: number): number {
  const steps = (TRACKS[track] || TRACKS.word).steps;
  return steps[Math.min(steps.length - 1, steps.indexOf(s) + 1)]!;
}
export function stepDown(track: Track, s: number): number {
  const steps = (TRACKS[track] || TRACKS.word).steps;
  return steps[Math.max(0, steps.indexOf(s) - 1)]!;
}
// What the learner sees of a step (DESIGN 5, 6.1, 11.2): every word has six levels, 0–5; a step that is an
// optional extra of a path carries a letter (a verb's forms choice "1a", its forms typing "4a"). `label`: the
// level shown; `bucket`: the main level (0–5) the word is counted under in lists, the home screen and the
// statistics, the one it has last passed on its path (a verb at 1a or 4a is in 4). The internal step `step` stays
// the index on the path. The review stage of a word is "5" (its exercises are named 5 and 5a by the screen).
const LEVELS: Record<Track, Record<number, [string, number]>> = {
  word: { 0: ["0", 0], 1: ["1", 1], 2: ["2", 2], 3: ["3", 3], 4: ["4", 4], 5: ["5", 5] },
  forms: { 0: ["0", 0], 1: ["1", 1], 2: ["2", 2], 3: ["3", 3], 4: ["4", 4], 5: ["1a", 4], 6: ["4a", 4], 7: ["5", 5] },
  formsRegular: { 0: ["0", 0], 1: ["1", 1], 2: ["2", 2], 3: ["3", 3], 4: ["4", 4], 7: ["5", 5] },
  sentence: { 0: ["0", 0], 1: ["1", 1], 2: ["2", 2], 3: ["3", 3], 4: ["4", 4], 5: ["5", 5] },
  past: { 0: ["0", 0], 1: ["1", 1], 2: ["2", 2], 3: ["3", 3], 4: ["4", 4], 5: ["1a", 4], 6: ["4a", 4], 7: ["5", 5] },
  pastRegular: { 0: ["0", 0], 1: ["1", 1], 2: ["2", 2], 3: ["3", 3], 4: ["4", 4], 7: ["5", 5] },
};
export const LEVEL_BUCKETS = 6;
export function levelOf(track: Track, step: number): { label: string; bucket: number } {
  const map = LEVELS[track] || LEVELS.word;
  const steps = (TRACKS[track] || TRACKS.word).steps;
  const at = steps.includes(step) ? step : Math.max(...steps.filter((x) => x <= Math.max(0, step)), steps[0]!);
  const [label, bucket] = map[Math.min(at, steps.at(-1)!)] || map[steps.at(-1)!]!;
  return { label, bucket };
}

// A stored state read on another path (a set gained or lost `conj`, a verb's forms changed, a word became a
// sentence card): a step beyond the path's last step is its last step, a step the path does not have is the one
// before it (either way with its mistakes cleared), and review bits that mean nothing there are cleared: `reviewBits`
// holds the 5/5a bits of a word's review stage only (a forms word and a sentence card complete theirs with one right
// answer).
// Changes `e`.
export function fit(e: WordState, track: Track = "word"): WordState {
  const T = TRACKS[track] || TRACKS.word;
  if (e.step > T.review) Object.assign(e, { step: T.review, reviewBits: 0, mistakes: 0 });
  if (!T.steps.includes(e.step))
    Object.assign(e, { step: Math.max(...T.steps.filter((x) => x < e.step)), mistakes: 0 });
  if (T.reviewEx || e.reviewBits > (BIT_GAP | BIT_RECALL)) e.reviewBits = 0;
  return e;
}

/* ---------------- the memory of a word (DESIGN 14) ---------------- */

// A learned word has a `stability`, a `difficulty` and the day `lastReviewDay` of the answer that last set them.
export const hasMemory = (e: WordState | null | undefined): e is Memorized =>
  !!e && e.stability! > 0 && e.difficulty! >= 1 && typeof e.lastReviewDay === "string";
const memOf = (e: Memorized): FS.Memory => ({ S: e.stability, D: e.difficulty });
const r4 = (x: number): number => Math.round(x * 1e4) / 1e4;
const targetOf = (ctx: Pick<EngineCtx, "target"> | null | undefined): number =>
  TARGETS.includes(ctx?.target as number) ? ctx!.target! : TARGET;
function remember(e: WordState, mem: FS.Memory, day: string): void {
  Object.assign(e, { stability: r4(mem.S), difficulty: r4(mem.D), lastReviewDay: day });
}
// A review of a word with a memory state: right or wrong, the days since `lastReviewDay` enter the formula.
function reviewMemory(e: Memorized, right: boolean, today: string | null | undefined): void {
  const t = today && e.lastReviewDay ? daysBetween(e.lastReviewDay, today) : 0;
  remember(e, FS.review(memOf(e), t, right), today || e.lastReviewDay);
}
// The word rests until recall falls to the target; a rest of 3 days or more is spread (fuzz) when `rng` is given.
function rest(e: WordState, today: string, ctx: Partial<Pick<EngineCtx, "rng" | "target">> | null | undefined): void {
  const days = FS.interval(e.stability!, targetOf(ctx), MAX_IV);
  e.intervalDays = ctx?.rng ? FS.fuzz(days, ctx.rng, MAX_IV) : days;
  e.due = addDays(today, e.intervalDays);
}
// The memory of a word learned for the first time on `day` (DESIGN 14.3): first("good") without a wrong answer,
// else first("hard"). Changes `e`.
export function learnFirst(e: WordState, day: string): WordState {
  remember(e, FS.first(e.wrongAnswers === 0 ? "good" : "hard"), day);
  return e;
}

/* ---------------- randomness and dates ---------------- */

// Small, fast seeded generator (mulberry32): returns a function giving floats in [0, 1).
export function seeded(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const randInt = (rng: Rng, lo: number, hi: number): number => lo + Math.floor(rng() * (hi - lo + 1));

const pad = (n: number): string => String(n).padStart(2, "0");

// The local calendar day of a Date (the day ends at local midnight).
export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// Calendar arithmetic on "YYYY-MM-DD" strings. Done in UTC, so daylight saving time cannot shift a day.
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + n)).toISOString().slice(0, 10);
}

export function daysBetween(a: string, b: string): number {
  const ms = (s: string): number => {
    const [y, m, d] = s.split("-").map(Number);
    return Date.UTC(y!, m! - 1, d);
  };
  return Math.round((ms(b) - ms(a)) / 864e5);
}

/* ---------------- word state ---------------- */

export function newState(): Learn {
  return { tick: 0, last: null, progress: {} };
}

export function fresh(nextTick: number): WordState {
  return {
    step: 0,
    mistakes: 0,
    nextTick,
    reviewBits: 0,
    intervalDays: 0,
    due: null,
    clean: true,
    answers: 0,
    wrongAnswers: 0,
    lastAnswerMs: 0,
  };
}

// Put off (DESIGN 17): out of the queue until the time `snoozedUntilMs`. Its other fields stay as they were. A time
// more than SNOOZE_MS ahead of `now` (a clock set back, a bad backup) counts as passed.
export const isPutOff = (e: WordState | null | undefined, now: number): boolean =>
  !!e && e.snoozedUntilMs !== undefined && e.snoozedUntilMs > now && e.snoozedUntilMs - now <= SNOOZE_MS;
// in the queue: not resting and not put off
export const isActive = (e: WordState | null | undefined, now: number): boolean =>
  !!e && e.due === null && !isPutOff(e, now);
export const isResting = (e: WordState | null | undefined, today: string): boolean => !!e && !!e.due && e.due > today; // hidden until its day
export const isDue = (e: WordState | null | undefined, today: string): boolean => !!e && !!e.due && e.due <= today; // its day has come, waiting to wake
export const isLearned = (e: WordState | null | undefined): boolean => !!e && e.intervalDays >= 1;

// The card's last SNOOZE_WINDOW judged answers (DESIGN 17): `recentWrongBits`, bit 0 the latest, 1 for wrong;
// absent is 0.
const WR_MASK = (1 << SNOOZE_WINDOW) - 1;
// `recentWrongBits` after one more judged answer: shifted, the answer in bit 0, older ones beyond the window dropped.
export const shiftWrong = (bits: number, wrong: boolean): number => ((bits << 1) | (wrong ? 1 : 0)) & WR_MASK;
// The wrong answers among the card's last SNOOZE_WINDOW (the ones of `recentWrongBits`).
export function wrongOfLast(bits: number | undefined): number {
  let n = 0;
  for (let x = (bits ?? 0) & WR_MASK; x; x &= x - 1) n++;
  return n;
}
// Whether the card may be put off: SNOOZE_AFTER or more wrong of its last SNOOZE_WINDOW answers.
export const mayPutOff = (e: WordState | null | undefined): boolean => wrongOfLast(e?.recentWrongBits) >= SNOOZE_AFTER;
// One judged answer of the learning run into the card's `recentWrongBits` (the app calls it: only mode "learn", never
// the level-0 card). Read by nothing of the schedule. Stored absent when 0. Changes `e`.
export function noteAnswer(e: WordState, wrong: boolean): void {
  const bits = shiftWrong(e.recentWrongBits ?? 0, wrong);
  if (bits) e.recentWrongBits = bits;
  else delete e.recentWrongBits;
}

// A resting word whose day has come re-enters the queue at the review stage, before everything else
// (nextTick = 0). Waking is gradual: only while fewer than REVIEW_ROOM review-stage words are active, the earliest
// day first, so a backlog of reviews cannot crowd out new words (see docs/design/IMPLEMENTATION.md). A word put off
// at `now` (DESIGN 17) is not counted towards REVIEW_ROOM but still is towards MAX_ACTIVE: the place it frees goes
// to new words (next(), rule 1), not to a waiting review.
export function wake(st: Learn, today: string, order: readonly string[], track: TrackOf | null, now: number): number {
  const pos = posOf(order);
  const last = (id: string): number => reviewOf(trackOf({ track }, id));
  const active = activeIds(st, order, now);
  const putOff = order.filter((id) => st.progress[id]?.due === null && isPutOff(st.progress[id], now)).length;
  const reviewing = active.filter((id) => st.progress[id]!.step >= last(id)).length;
  const room = Math.min(REVIEW_ROOM - reviewing, MAX_ACTIVE - active.length - putOff);
  if (room <= 0) return 0;
  const due = order.filter((id) => isDue(st.progress[id], today));
  due.sort((a, b) =>
    st.progress[a]!.due! < st.progress[b]!.due!
      ? -1
      : st.progress[a]!.due! > st.progress[b]!.due!
        ? 1
        : pos.get(a)! - pos.get(b)!,
  );
  const woken = due.slice(0, room);
  for (const id of woken)
    Object.assign(st.progress[id]!, {
      due: null,
      step: last(id),
      reviewBits: 0,
      nextTick: 0,
      clean: true,
      mistakes: 0,
    });
  return woken.length;
}

// Active words of the enabled sets: they have an entry and are in the queue (neither resting nor put off at `now`).
function activeIds(st: Learn, order: readonly string[], now: number): string[] {
  return order.filter((id) => isActive(st.progress[id], now));
}

function newIds(st: Learn, order: readonly string[], n: number): string[] {
  const out: string[] = [];
  for (const id of order) {
    if (!st.progress[id]) {
      out.push(id);
      if (out.length >= n) break;
    }
  }
  return out;
}

// The next BATCH new words, due one after another from now on.
export function introduce(st: Learn, order: readonly string[]): string[] {
  const ids = newIds(st, order, BATCH);
  ids.forEach((id, i) => (st.progress[id] = fresh(st.tick + i)));
  return ids;
}

// Which exercise a word at its current step gets: "0".."4", or "5" / "5a" in the review stage.
// Review stage: the one not passed yet; both open: 5 first until the word has been learned once, then random.
// A forms word or a past card: the exercise of its step (TRACKS), "fs" (form in a sentence) at step 7.
// A sentence card: the exercise of its step, "sw" (the whole sentence typed) at step 5, reviews included.
export function exerciseFor(e: WordState, rng: Rng, track: Track = "word"): ExerciseId {
  const T = TRACKS[track] || TRACKS.word;
  if (T.reviewEx) return e.step < T.review ? T.ex(e.step) : T.reviewEx;
  if (e.step < REVIEW) return String(e.step) as ExerciseId;
  const gapDone = (e.reviewBits & BIT_GAP) !== 0,
    recallDone = (e.reviewBits & BIT_RECALL) !== 0;
  if (gapDone && !recallDone) return "5a";
  if (recallDone && !gapDone) return "5";
  if (e.intervalDays === 0) return "5";
  return rng() < 0.5 ? "5" : "5a";
}

// Smallest `nextTick` first; ties go to the word earlier in the learning order.
function earliest(ids: readonly string[], st: Learn, pos: Map<string, number>): string | null {
  let best: string | null = null;
  for (const id of ids) {
    if (
      best === null ||
      st.progress[id]!.nextTick < st.progress[best]!.nextTick ||
      (st.progress[id]!.nextTick === st.progress[best]!.nextTick && pos.get(id)! < pos.get(best)!)
    )
      best = id;
  }
  return best;
}

const positions = new WeakMap<readonly string[], Map<string, number>>();
function posOf(order: readonly string[]): Map<string, number> {
  let m = positions.get(order);
  if (!m) {
    m = new Map(order.map((id, i) => [id, i]));
    positions.set(order, m);
  }
  return m;
}

// Chooses the next exercise (DESIGN 6.3) and introduces new words when needed (changes `st`). A word put off at
// `now` (DESIGN 17) is not active: never chosen, and not counted towards LOW_WATER or MAX_ACTIVE (waking still
// counts it towards MAX_ACTIVE, wake()).
// Returns { id, ex, introduced } or { done: true, introduced: [] } when no active word is left.
export function next(
  st: Learn,
  { order, today, rng, track = null, now }: Pick<EngineCtx, "order" | "today" | "rng" | "track"> & { now: number },
): { id: string; ex: ExerciseId; introduced: string[]; done?: undefined } | { done: true; introduced: string[] } {
  wake(st, today, order, track, now);
  const pos = posOf(order);
  const introduced: string[] = [];
  let active = activeIds(st, order, now);
  const hasNew = () => order.some((id) => !st.progress[id]);

  // 1. Keep the young part of the queue filled.
  const young = active.filter((id) => st.progress[id]!.step <= 2).length;
  const room = () => activeIds(st, order, now).length < MAX_ACTIVE;
  if (young < LOW_WATER && room() && hasNew()) {
    introduced.push(...introduce(st, order));
    active = activeIds(st, order, now);
  }

  const others = active.filter((id) => id !== st.last);
  const pick = (id: string): { id: string; ex: ExerciseId; introduced: string[] } => {
    const tr = trackOf({ track }, id);
    return { id, ex: exerciseFor(fit(st.progress[id]!, tr), rng, tr), introduced };
  };

  // 2. The earliest eligible word, never the one just shown.
  const eligible = others.filter((id) => st.progress[id]!.nextTick <= st.tick);
  if (eligible.length) return pick(earliest(eligible, st, pos)!);

  // 3. Nothing is due yet: bring in new words if there is room.
  if (room() && hasNew()) {
    const ids = introduce(st, order);
    introduced.push(...ids);
    return pick(earliest(ids, st, pos)!);
  }

  // 4. Take the earliest word early rather than stall; the word just shown only if it is the only one.
  if (others.length) return pick(earliest(others, st, pos)!);
  if (active.length) return pick(active[0]!);

  // 5. Done for today.
  return { done: true, introduced };
}

// Applies an answer (DESIGN 6.2; 11.2 for forms words; 14.3 at the review stage; 15.2 for sentence cards). `ex` is
// the exercise that was shown ("0".."5a", "fs", a sentence card's "0".."sw"). Returns what happened, for the
// statistics: { isNew, entered, completed: null | "first" | "later", dropped }. A sitting step of a forms word
// answered here counts as a sitting of one question.
// Review stage: a word learned for the first time needs 5 and 5a (a forms word one sentence, a sentence card one
// sw) and gets first("good"), or first("hard") after any wrong answer; a learned word (intervalDays >= 1) is reviewed
// with one exercise.
// The first answer of a waking (clean) is the model's review; after a wrong one the word stays in the queue until
// an answer is right. A word that dropped out keeps its memory: completing the stage again is a later review.
export function answer(
  st: Learn,
  id: string,
  ex: ExerciseId,
  correct: boolean,
  ctx: Pick<EngineCtx, "today" | "rng" | "now" | "track" | "target">,
): Outcome & { passed?: boolean } {
  const tr = trackOf(ctx, id);
  const T = TRACKS[tr];
  const { today, rng } = ctx;
  let e = st.progress[id];
  if (!e) e = st.progress[id] = fresh(st.tick);
  fit(e, tr);
  if (T.sittings.includes(e.step)) {
    const out = answerSlot(st, id, correct, ctx);
    return out.dropped ? out : { ...out, ...endSitting(st, id, correct, ctx) };
  }
  const out = count(st, id, e, ctx);

  if (correct) {
    if (e.step < T.review) {
      e.step = stepUp(tr, e.step);
      e.mistakes = 0;
      e.nextTick = st.tick + randInt(rng, ...GAP_OK);
      if (e.step === T.review) {
        e.reviewBits = 0;
        e.clean = true;
        out.entered = true;
      }
    } else {
      // one right answer completes a last step of one exercise (a forms word, a sentence card: DESIGN 11.2, 15.2); a
      // word needs 5 and 5a the first time, either of them in a review
      if (!T.reviewEx) e.reviewBits |= ex === "5a" ? BIT_RECALL : BIT_GAP;
      const done = !!T.reviewEx || (e.intervalDays >= 1 ? e.reviewBits !== 0 : e.reviewBits === (BIT_GAP | BIT_RECALL));
      if (done) {
        out.completed = e.intervalDays === 0 && !hasMemory(e) ? "first" : "later";
        if (!hasMemory(e)) learnFirst(e, today);
        else if (e.intervalDays >= 1 && e.clean) reviewMemory(e, true, today);
        rest(e, today, ctx);
        e.reviewBits = 0;
        e.mistakes = 0;
        e.clean = true;
      } else {
        e.nextTick = st.tick + randInt(rng, ...GAP_OK);
      }
    }
  } else {
    if (e.step === T.review && e.intervalDays >= 1 && e.clean && hasMemory(e)) reviewMemory(e, false, today);
    e.wrongAnswers += 1;
    e.mistakes += 1;
    e.clean = false;
    e.nextTick = st.tick + randInt(rng, ...GAP_BAD);
    if (e.mistakes >= T.drop(e.step)) {
      if (e.step === T.review) {
        e.reviewBits = 0;
        e.intervalDays = 0;
      }
      e.step = stepDown(tr, e.step);
      e.mistakes = 0;
      out.dropped = true;
    }
  }
  return out;
}

// One answered exercise of a word: the counters every answer moves. An answer ends a put-off (DESIGN 17).
function count(st: Learn, id: string, e: WordState, { now = 0 }: Pick<EngineCtx, "now">): Outcome {
  // a word marked "I know this" before its first answer was counted new on the day of the mark (21)
  const out: Outcome = { isNew: e.answers === 0 && !hasMemory(e), entered: false, completed: null, dropped: false };
  st.tick += 1;
  st.last = id;
  e.answers += 1;
  e.lastAnswerMs = now;
  delete e.snoozedUntilMs;
  return out;
}

/* ---------------- sittings of a forms word (DESIGN 11.2) ---------------- */

// One question of a sitting (forms choice or forms typing): it counts as an exercise. A wrong one adds to the
// mistakes of the step; the FORMS_DROP-th moves the word one step down at once (`dropped`: the sitting ends).
export function answerSlot(
  st: Learn,
  id: string,
  correct: boolean,
  ctx: Pick<EngineCtx, "rng" | "now" | "track">,
): Outcome {
  const tr = trackOf(ctx, id);
  let e = st.progress[id];
  if (!e) e = st.progress[id] = fresh(st.tick);
  fit(e, tr);
  const out = count(st, id, e, ctx);
  if (correct) return out;
  e.wrongAnswers += 1;
  e.mistakes += 1;
  e.clean = false;
  e.nextTick = st.tick + randInt(ctx.rng, ...GAP_BAD);
  if (e.mistakes >= TRACKS[tr].drop(e.step)) {
    e.step = stepDown(tr, e.step);
    e.mistakes = 0;
    out.dropped = true;
  }
  return out;
}

// The end of a sitting in which every slot was answered once. All right: the step is passed. Otherwise the
// word comes back after the "wrong" gap and the whole sitting is repeated; its mistakes stay counted.
// Returns { passed, entered } (entered: the word reached its last step).
export function endSitting(
  st: Learn,
  id: string,
  allRight: boolean,
  ctx: Pick<EngineCtx, "rng" | "track">,
): { passed: boolean; entered: boolean } {
  const tr = trackOf(ctx, id);
  const e = fit(st.progress[id]!, tr);
  const out = { passed: !!allRight, entered: false };
  if (!allRight) {
    e.nextTick = st.tick + randInt(ctx.rng, ...GAP_BAD);
    return out;
  }
  e.step = stepUp(tr, e.step);
  e.mistakes = 0;
  e.nextTick = st.tick + randInt(ctx.rng, ...GAP_OK);
  if (e.step === TRACKS[tr].review) {
    e.clean = true;
    out.entered = true;
  }
  return out;
}

/* ---------------- RANDOM mode (DESIGN 6.4) ---------------- */

export function learnedIds(st: Learn, order: readonly string[]): string[] {
  return order.filter((id) => isLearned(st.progress[id]));
}

// A random learned word (not the one just shown, if there is another, nor one put off at `now`, DESIGN 17) and a
// random exercise of 5 / 5a; a forms word gets its step-7 exercise (a form in a sentence), a sentence card the whole
// sentence (sw).
export function randomNext(
  st: Learn,
  { order, rng, track = null, now }: Pick<EngineCtx, "order" | "rng" | "track"> & { now: number },
): { done: true; id?: undefined; ex?: undefined } | { id: string; ex: ExerciseId; done?: undefined } {
  const ids = learnedIds(st, order).filter((id) => !isPutOff(st.progress[id], now));
  if (!ids.length) return { done: true };
  const pool = ids.length > 1 ? ids.filter((id) => id !== st.last) : ids;
  const id = pool[Math.floor(rng() * pool.length)]!;
  const ex = rng() < 0.5 ? "5" : "5a";
  const tr = trackOf({ track }, id);
  return { id, ex: TRACKS[tr].reviewEx ?? ex };
}

// A correct answer changes nothing in the schedule; a wrong one is a wrong review of the model (DESIGN 14.3) and
// sends the word back to the review stage, graded for this waking (clean = false): its next right answer rests
// it. `intervalDays` keeps the days of the last rest.
export function randomAnswer(
  st: Learn,
  id: string,
  correct: boolean,
  { rng, now = 0, track = null, today = null }: Pick<EngineCtx, "rng" | "now" | "track"> & { today?: string | null },
): { relearn: boolean } {
  const e = st.progress[id]!;
  st.tick += 1;
  st.last = id;
  e.answers += 1;
  e.lastAnswerMs = now;
  delete e.snoozedUntilMs;
  if (correct) return { relearn: false };
  if (hasMemory(e)) reviewMemory(e, false, today);
  e.wrongAnswers += 1;
  Object.assign(e, {
    step: reviewOf(trackOf({ track }, id)),
    due: null,
    reviewBits: 0,
    mistakes: 0,
    clean: false,
    nextTick: st.tick + randInt(rng, ...GAP_BAD),
  });
  return { relearn: true };
}

/* ---------------- "I know this" and other word actions ---------------- */

// "I know this" (exercise screens and the word card): the word is learned at once, without an answer, and rests
// (DESIGN 14.3). A word without a memory state gets first("easy"); one with it keeps it, graded as an "easy" right
// review for the days since `lastReviewDay`, and a resting word's day never comes sooner (21; the rest is capped, as
// more than MAX_IV days are left when the device's date went back). No exercise is counted (tick, answers, wrongAnswers
// unchanged).
// A young word of the queue (introduced, steps 0–2, never learned) marked as known gives its place to the next
// new word in learning order at once, at step 0 and due now, when new words are left and the queue has room by
// the rule of next() (DESIGN 6.2). `ctx.order` is needed for that; without it no word replaces.
// `ctx.rng` spreads the rest (fuzz) and `ctx.target` sets it, as for any rest. A mark ends a put-off and clears the
// last answers `recentWrongBits` (DESIGN 17).
// Returns { prev, counted, isNew, added }: the previous entry (null if the word was new) for undoWord(), whether it
// counts as a newly learned word in the statistics (not if it was already learned), whether it counts as a new word
// started (never answered and no memory state: its first answer later is not new, 21), and the id of the word
// introduced in its place (or null).
export function markLearned(
  st: Learn,
  id: string,
  today: string,
  track: Track = "word",
  ctx: (Partial<Pick<EngineCtx, "order" | "rng" | "target">> & { now: number }) | null = null,
): { prev: WordState | null; counted: boolean; isNew: boolean; added: string | null } {
  const old = st.progress[id];
  const prev = old ? { ...old } : null;
  const e = old || fresh(st.tick);
  Object.assign(e, { step: reviewOf(track), reviewBits: 0, mistakes: 0, clean: true });
  delete e.snoozedUntilMs;
  delete e.recentWrongBits;
  if (hasMemory(e)) remember(e, FS.review(memOf(e), Math.max(0, daysBetween(e.lastReviewDay, today)), "easy"), today);
  else remember(e, FS.first("easy"), today);
  rest(e, today, ctx);
  if (prev?.due && e.due! < prev.due)
    Object.assign(e, { due: prev.due, intervalDays: Math.min(MAX_IV, daysBetween(today, prev.due)) });
  st.progress[id] = e;
  let added: string | null = null;
  if (ctx?.order && !!prev && isActive(prev, ctx.now) && prev.step <= 2 && prev.intervalDays === 0) {
    const [next] = newIds(st, ctx.order, 1);
    if (next !== undefined && activeIds(st, ctx.order, ctx.now).length < MAX_ACTIVE) {
      st.progress[next] = fresh(st.tick);
      added = next;
    }
  }
  return { prev, counted: !isLearned(prev), isNew: !prev || (prev.answers === 0 && !hasMemory(prev)), added };
}

// Put off for an hour (DESIGN 17): the word is out of the queue until `now` + SNOOZE_MS, and its last answers
// (`recentWrongBits`) start afresh; nothing else changes (no answer, no tick, no memory state). Returns its state
// before, for undoWord(), which gives `recentWrongBits` back too; null for a word without progress, which is left as
// it is.
export function snooze(st: Learn, id: string, now: number): WordState | null {
  const e = st.progress[id];
  if (!e) return null;
  const prev = { ...e };
  e.snoozedUntilMs = now + SNOOZE_MS;
  delete e.recentWrongBits;
  return prev;
}

// Puts a word back as it was before markLearned() or snooze() (undo). `added`: the words introduced since (in its
// place, or in the place a put-off freed); each goes again unless it was answered or it is `onScreen`.
export function undoWord(
  st: Learn,
  id: string,
  prev: WordState | null,
  added: readonly string[] = [],
  onScreen: string | null = null,
): void {
  if (prev) st.progress[id] = { ...prev };
  else delete st.progress[id];
  for (const a of added) if (a !== onScreen && st.progress[a]?.answers === 0) delete st.progress[a];
}

// "Learn again": the word becomes new. Returns what restoreWord() needs to put it back (undo).
export function resetWord(st: Learn, id: string): { prev: WordState | null; last: boolean } {
  const e = st.progress[id];
  const saved = { prev: e ? (JSON.parse(JSON.stringify(e)) as WordState) : null, last: st.last === id };
  delete st.progress[id];
  if (saved.last) st.last = null;
  return saved;
}

// Undo of resetWord(): the word's entry exactly as it was, and the word shown last again if the reset cleared it
// and no other word has been shown since.
export function restoreWord(st: Learn, id: string, saved: { prev: WordState | null; last: boolean }): void {
  if (saved.prev) st.progress[id] = JSON.parse(JSON.stringify(saved.prev)) as WordState;
  if (saved.last && st.last === null) st.last = id;
}

// Debug: put a word at a step (0..5, a forms word 0..7) and make it the next exercise. The word shown last is
// forgotten, so neither "never the word just shown" nor the turn-taking after a sentence (6.3) holds it back, and a
// put-off (DESIGN 17) ends.
export function placeAt(st: Learn, id: string, s: number): void {
  const e = st.progress[id] || fresh(st.tick);
  const lowest = Math.min(0, ...Object.values(st.progress).map((x) => x.nextTick));
  Object.assign(e, { step: s, mistakes: 0, reviewBits: 0, due: null, clean: true, nextTick: lowest - 1 });
  delete e.snoozedUntilMs;
  st.progress[id] = e;
  st.last = null;
}

/* ---------------- summaries ---------------- */

// Word state for lists and statistics: new | learning | learned | mastered (a rest of MATURE_IV days or more).
export function wordStatus(e: WordState | null | undefined): "new" | "learning" | "learned" | "mastered" {
  if (!e) return "new";
  if (e.intervalDays >= MATURE_IV) return "mastered";
  if (e.intervalDays >= 1) return "learned";
  return "learning";
}

// Queue summary for the home screen. steps: active words by level, the six buckets 0–5 of levelOf(); a word put off
// at `now` (DESIGN 17) is in none of them, nor in `due`.
export function queueSummary(
  st: Learn,
  order: readonly string[],
  today: string,
  track: TrackOf | null,
  now: number,
): QueueSummary {
  const steps = Array<number>(LEVEL_BUCKETS).fill(0);
  const r = { fresh: 0, steps, due: 0, resting: 0, tomorrow: 0, learned: 0, mastered: 0 } as QueueSummary;
  const tomorrow = addDays(today, 1);
  for (const id of order) {
    const e = st.progress[id];
    if (!e) {
      r.fresh++;
      continue;
    }
    if (e.intervalDays >= 1) r.learned++;
    if (wordStatus(e) === "mastered") r.mastered++;
    if (e.due && e.due > today) {
      r.resting++;
      if (e.due <= tomorrow) r.tomorrow++;
    } else if (e.due) {
      r.due++; // its day has come, it wakes when the queue has room
    } else if (!isPutOff(e, now)) {
      const last = reviewOf(trackOf({ track }, id));
      r.steps[levelOf(trackOf({ track }, id), Math.min(e.step, last)).bucket]!++;
      if (e.step >= last && e.intervalDays >= 1) r.due++;
    }
  }
  r.active = r.steps.reduce((a, b) => a + b, 0);
  return r;
}
