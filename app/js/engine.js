// The learning engine (docs/design/DESIGN.md, sections 6 and 14): which word comes next and what an answer does
// to it.
// Pure logic: no DOM, no storage, no clock. Randomness comes from the `rng` passed in (Math.random in the app,
// a seeded generator in tests and in tools/simulate.mjs), "today" is a "YYYY-MM-DD" string.
//
// Engine state:  { tick, last, progress }
//   tick      global exercise counter, +1 for every answered exercise
//   last      id of the word answered last (never shown twice in a row if anything else can be shown)
//   progress  id -> word state (see fresh() below and DESIGN 6.1); a learned word also has st, df, lr (14.2)
// Context:       { order, today, rng, track, target }
//   order     ids of the enabled courses in learning order (rank); words outside it are ignored
//   track     id -> "word" | "forms" | "formsRegular": the path a word follows (TRACKS below); absent: "word"
//   target    the chance of recall at which a rest ends (DESIGN 14.1, one of TARGETS); absent: TARGET
import * as FS from "./fsrs.js";

// Tuned with tools/simulate.mjs against the targets of DESIGN section 9.
export const LOW_WATER = 5; // introduce new words when fewer young words (steps 0–2) than this are active
export const MAX_ACTIVE = 31; // never introduce new words while this many words are active
export const REVIEW_ROOM = 8; // due words wake only while fewer review-stage words than this are active (14.7)
export const BATCH = 10; // new words introduced at once
export const GAP_OK = [8, 14]; // exercises until a word comes back after a correct answer
export const GAP_BAD = [20, 30]; // ... after a wrong answer
export const DROP_AFTER = 2; // wrong answers at one step that move a word one level down
export const MAX_IV = 180; // longest rest in days (DESIGN 14.1)
export const MATURE_IV = 21; // a word resting this many days or more is mastered (DESIGN 14.4)
export const TARGET = 0.95; // the chance of recall at which a rest ends, by default (DESIGN 14.1)
export const TARGETS = [0.95, 0.93, 0.9]; // the targets the learner can choose
export const REVIEW = 5; // the review stage (exercises 5 and 5a)
export const BIT_GAP = 1; // review stage: exercise 5 passed
export const BIT_RECALL = 2; // review stage: exercise 5a passed

export const FORMS_DROP = 3; // mistakes (over the sittings of a step, or at step 7) that move a forms word down
export const FORMS_NEED = 1; // right answers at step 7 that make a forms word learned (owner, 2026-12-02)
export const FORMS_REVIEW = 7; // the last step of a forms word: form in a sentence, reviews

// The exercise of each step of a verb with forms before its last one (DESIGN 11.2): card, choice of the
// infinitive, vowels, letters, the infinitive typed, forms choice and forms typing of the irregular persons.
const FORMS_EX = { 0: "0", 1: "1", 2: "2", 3: "3", 4: "5a", 5: "fc", 6: "ft" };
const formsDrop = (s) => ([5, 6, FORMS_REVIEW].includes(s) ? FORMS_DROP : DROP_AFTER);

// The paths of a word (DESIGN 6 and 11.2). `steps`: the steps in order (a word goes up and down along them);
// `ex(s)`: the exercise of a step before the last; `review`: the last step (where a word is learned and where
// reviews happen); `sittings`: steps that ask the irregular forms of a verb in one sitting (answerSlot /
// endSitting); `drop(s)`: wrong answers at a step that move the word one step down.
//   word          a word without forms: steps 0–5 (5 = exercises 5 and 5a)
//   forms         a verb with irregular forms: steps 0–7
//   formsRegular  a verb whose every form is regular: steps 0–4, then 7 (no sittings)
// A forms word keeps the stored shape of a "word": `s` goes up to 7, and at step 7 `p` counts right answers
// instead of holding the bits of exercises 5 and 5a.
export const TRACKS = {
  word: { steps: [0, 1, 2, 3, 4, 5], ex: (s) => String(s), review: REVIEW, sittings: [], drop: () => DROP_AFTER },
  forms: {
    steps: [0, 1, 2, 3, 4, 5, 6, 7],
    ex: (s) => FORMS_EX[s],
    review: FORMS_REVIEW,
    sittings: [5, 6],
    drop: formsDrop,
  },
  formsRegular: {
    steps: [0, 1, 2, 3, 4, 7],
    ex: (s) => FORMS_EX[s],
    review: FORMS_REVIEW,
    sittings: [],
    drop: formsDrop,
  },
};
const trackOf = (ctx, id) => (ctx && typeof ctx.track === "function" && TRACKS[ctx.track(id)] ? ctx.track(id) : "word");
export const isFormsTrack = (track) => track === "forms" || track === "formsRegular";
export const reviewOf = (track) => (TRACKS[track] || TRACKS.word).review;
// The step after `s` on a path, and the one before (not below the first).
export function stepUp(track, s) {
  const steps = (TRACKS[track] || TRACKS.word).steps;
  return steps[Math.min(steps.length - 1, steps.indexOf(s) + 1)];
}
export function stepDown(track, s) {
  const steps = (TRACKS[track] || TRACKS.word).steps;
  return steps[Math.max(0, steps.indexOf(s) - 1)];
}
// What the learner sees of a step (DESIGN 5, 6.1, 11.2): every word has six levels, 0–5; a step that is an
// optional extra of a path carries a letter (a verb's forms choice "1a", its forms typing "4a"). `label`: the
// level shown; `bucket`: the main level (0–5) the word is counted under in lists, the home screen and the
// statistics, the one it has last passed on its path (a verb at 1a or 4a is in 4). The internal step `s` stays
// the index on the path. The review stage of a word is "5" (its exercises are named 5 and 5a by the screen).
const LEVELS = {
  word: { 0: ["0", 0], 1: ["1", 1], 2: ["2", 2], 3: ["3", 3], 4: ["4", 4], 5: ["5", 5] },
  forms: { 0: ["0", 0], 1: ["1", 1], 2: ["2", 2], 3: ["3", 3], 4: ["4", 4], 5: ["1a", 4], 6: ["4a", 4], 7: ["5", 5] },
  formsRegular: { 0: ["0", 0], 1: ["1", 1], 2: ["2", 2], 3: ["3", 3], 4: ["4", 4], 7: ["5", 5] },
};
export const LEVEL_BUCKETS = 6;
export function levelOf(track, s) {
  const map = LEVELS[track] || LEVELS.word;
  const steps = (TRACKS[track] || TRACKS.word).steps;
  const at = steps.includes(s) ? s : Math.max(...steps.filter((x) => x <= Math.max(0, s)), steps[0]);
  const [label, bucket] = map[Math.min(at, steps.at(-1))] || map[steps.at(-1)];
  return { label, bucket };
}

// Right answers at step 7 a forms word needs: one, to be learned and in every review (DESIGN 11.2). Stored
// progress of the time of ten sentences (p up to 9 at step 7) is fitted to it and learned by its next right answer.
export const formsNeed = () => FORMS_NEED;

// A stored state read on another path (a set gained or lost `conj`, a verb's forms changed): a step beyond the
// path's last step is its last step, a step the path does not have is the one before it, and review bits or
// counts that mean nothing there are cleared. A learned word without a memory state gets one (fitMemory).
// Changes `e`.
export function fit(e, track = "word", today = null) {
  const T = TRACKS[track] || TRACKS.word;
  if (e.s > T.review) Object.assign(e, { s: T.review, p: 0 });
  if (!T.steps.includes(e.s)) Object.assign(e, { s: Math.max(...T.steps.filter((x) => x < e.s)), f: 0 });
  if (track === "word" && e.p > (BIT_GAP | BIT_RECALL)) e.p = 0;
  if (isFormsTrack(track) && e.p > FORMS_NEED) e.p = FORMS_NEED;
  return fitMemory(e, today);
}

/* ---------------- the memory of a word (DESIGN 14) ---------------- */

// A learned word has a stability `st`, a difficulty `df` and the day `lr` of the answer that last set them.
export const hasMemory = (e) => !!e && e.st > 0 && e.df >= 1 && typeof e.lr === "string";
const memOf = (e) => ({ S: e.st, D: e.df });
const r4 = (x) => Math.round(x * 1e4) / 1e4;
const targetOf = (ctx) => (TARGETS.includes(ctx?.target) ? ctx.target : TARGET);
function remember(e, mem, day) {
  Object.assign(e, { st: r4(mem.S), df: r4(mem.D), lr: day });
}
// A review of a word with a memory state: right or wrong, the days since `lr` enter the formula.
function reviewMemory(e, right, today) {
  const t = today && e.lr ? daysBetween(e.lr, today) : 0;
  remember(e, FS.review(memOf(e), t, right), today || e.lr);
}
// The word rests until recall falls to the target; a rest of 3 days or more is spread (fuzz) when `rng` is given.
function rest(e, today, ctx) {
  const days = FS.interval(e.st, targetOf(ctx), MAX_IV);
  e.iv = ctx?.rng ? FS.fuzz(days, ctx.rng, MAX_IV) : days;
  e.due = addDays(today, e.iv);
}
// The state a learned word without one gets when it is first read (DESIGN 14.5), as if its old rests of
// 1, 2, … iv − 1 days had been right reviews of this model after its first learning ("good" without a wrong
// answer, else "hard"). lr: the start of its current rest (due − iv), else the day of its last answer, else
// `today`; without any of them the word is left as it is. Changes `e`.
export function fitMemory(e, today = null) {
  if (!e || !(e.iv >= 1) || hasMemory(e)) return e;
  const lr = e.due ? addDays(e.due, -e.iv) : e.t > 0 ? dayKey(new Date(e.t)) : today;
  if (!lr) return e;
  let mem = FS.first(e.w === 0 ? "good" : "hard");
  for (let t = 1; t < e.iv; t++) mem = FS.review(mem, t, true);
  remember(e, mem, lr);
  return e;
}

// The steps of a forms word before the shorter path of DESIGN 11.2 (owner's correction, 2026-11-25): 0 card,
// 1 choice, 2 forms choice, 3 vowels, 4 letters, 5 infinitive typed, 6 forms choice, 7 forms typing, 8 sentences.
// Old step -> new step: the step of the same exercise, or the one before when it is gone (the early forms
// choice). Used once on the progress of the version before (app.js, boot); fit() then places a step a regular
// verb does not have (5, 6) on step 4. The right answers of the sentences (p) are kept; mistakes start again.
export const OLD_FORMS_STEP = [0, 1, 2, 2, 3, 4, 5, 6, 7];
export function migrateFormsStep(e, track) {
  if (!e || !isFormsTrack(track)) return false;
  const s = OLD_FORMS_STEP[Math.min(8, Math.max(0, e.s))];
  Object.assign(e, { s, f: 0 });
  fit(e, track);
  return true;
}

/* ---------------- randomness and dates ---------------- */

// Small, fast seeded generator (mulberry32): returns a function giving floats in [0, 1).
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const randInt = (rng, lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));

const pad = (n) => String(n).padStart(2, "0");

// The local calendar day of a Date (the day ends at local midnight).
export function dayKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// Calendar arithmetic on "YYYY-MM-DD" strings. Done in UTC, so daylight saving time cannot shift a day.
export function addDays(day, n) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function daysBetween(a, b) {
  const ms = (s) => {
    const [y, m, d] = s.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((ms(b) - ms(a)) / 864e5);
}

/* ---------------- word state ---------------- */

export function newState() {
  return { tick: 0, last: null, progress: {} };
}

export function fresh(at) {
  return { s: 0, f: 0, at, p: 0, iv: 0, due: null, clean: true, n: 0, w: 0, t: 0 };
}

export const isActive = (e) => !!e && e.due === null; // in the queue
export const isResting = (e, today) => !!e && !!e.due && e.due > today; // hidden until its day
export const isDue = (e, today) => !!e && !!e.due && e.due <= today; // its day has come, waiting to wake
export const isLearned = (e) => !!e && e.iv >= 1;

// A resting word whose day has come re-enters the queue at the review stage, before everything else
// (at = 0). Waking is gradual: only while fewer than REVIEW_ROOM review-stage words are active, the earliest
// day first, so a backlog of reviews cannot crowd out new words (see "Deviations" in README.md).
export function wake(st, today, order = Object.keys(st.progress), track = null) {
  const pos = posOf(order);
  const last = (id) => reviewOf(trackOf({ track }, id));
  const active = activeIds(st, order);
  const reviewing = active.filter((id) => st.progress[id].s >= last(id)).length;
  const room = Math.min(REVIEW_ROOM - reviewing, MAX_ACTIVE - active.length);
  if (room <= 0) return 0;
  const due = order.filter((id) => isDue(st.progress[id], today));
  due.sort((a, b) =>
    st.progress[a].due < st.progress[b].due
      ? -1
      : st.progress[a].due > st.progress[b].due
        ? 1
        : pos.get(a) - pos.get(b),
  );
  const woken = due.slice(0, room);
  for (const id of woken) {
    fitMemory(st.progress[id], today); // before `due` goes: an old word's last review is due − iv (DESIGN 14.5)
    Object.assign(st.progress[id], { due: null, s: last(id), p: 0, at: 0, clean: true, f: 0 });
  }
  return woken.length;
}

// Active words of the enabled sets: they have an entry and are in the queue.
function activeIds(st, order) {
  return order.filter((id) => isActive(st.progress[id]));
}

function newIds(st, order, n) {
  const out = [];
  for (const id of order) {
    if (!st.progress[id]) {
      out.push(id);
      if (out.length >= n) break;
    }
  }
  return out;
}

// The next BATCH new words, due one after another from now on.
export function introduce(st, order) {
  const ids = newIds(st, order, BATCH);
  ids.forEach((id, i) => (st.progress[id] = fresh(st.tick + i)));
  return ids;
}

// Which exercise a word at its current step gets: "0".."4", or "5" / "5a" in the review stage.
// Review stage: the one not passed yet; both open: 5 first until the word has been learned once, then random.
// A forms word: the exercise of its step (TRACKS), "fs" (form in a sentence) at step 7.
export function exerciseFor(e, rng, track = "word") {
  const T = TRACKS[track] || TRACKS.word;
  if (isFormsTrack(track)) return e.s < T.review ? T.ex(e.s) : "fs";
  if (e.s < REVIEW) return String(e.s);
  const gapDone = (e.p & BIT_GAP) !== 0,
    recallDone = (e.p & BIT_RECALL) !== 0;
  if (gapDone && !recallDone) return "5a";
  if (recallDone && !gapDone) return "5";
  if (e.iv === 0) return "5";
  return rng() < 0.5 ? "5" : "5a";
}

// Smallest `at` first; ties go to the word earlier in the learning order.
function earliest(ids, st, pos) {
  let best = null;
  for (const id of ids) {
    if (
      best === null ||
      st.progress[id].at < st.progress[best].at ||
      (st.progress[id].at === st.progress[best].at && pos.get(id) < pos.get(best))
    )
      best = id;
  }
  return best;
}

const positions = new WeakMap();
function posOf(order) {
  let m = positions.get(order);
  if (!m) {
    m = new Map(order.map((id, i) => [id, i]));
    positions.set(order, m);
  }
  return m;
}

// Chooses the next exercise (DESIGN 6.3) and introduces new words when needed (changes `st`).
// Returns { id, ex, introduced } or { done: true, introduced: [] } when no active word is left.
export function next(st, { order, today, rng, track = null }) {
  wake(st, today, order, track);
  const pos = posOf(order);
  const introduced = [];
  let active = activeIds(st, order);
  const hasNew = () => order.some((id) => !st.progress[id]);

  // 1. Keep the young part of the queue filled.
  const young = active.filter((id) => st.progress[id].s <= 2).length;
  const room = () => activeIds(st, order).length < MAX_ACTIVE;
  if (young < LOW_WATER && room() && hasNew()) {
    introduced.push(...introduce(st, order));
    active = activeIds(st, order);
  }

  const others = active.filter((id) => id !== st.last);
  const pick = (id) => {
    const tr = trackOf({ track }, id);
    return { id, ex: exerciseFor(fit(st.progress[id], tr, today), rng, tr), introduced };
  };

  // 2. The earliest eligible word, never the one just shown.
  const eligible = others.filter((id) => st.progress[id].at <= st.tick);
  if (eligible.length) return pick(earliest(eligible, st, pos));

  // 3. Nothing is due yet: bring in new words if there is room.
  if (room() && hasNew()) {
    const ids = introduce(st, order);
    introduced.push(...ids);
    return pick(earliest(ids, st, pos));
  }

  // 4. Take the earliest word early rather than stall; the word just shown only if it is the only one.
  if (others.length) return pick(earliest(others, st, pos));
  if (active.length) return pick(active[0]);

  // 5. Done for today.
  return { done: true, introduced };
}

// Applies an answer (DESIGN 6.2; 11.2 for forms words; 14.3 at the review stage). `ex` is the exercise that was
// shown ("0".."5a", "fs"). Returns what happened, for the statistics: { isNew, entered, completed: null | "first"
// | "later", dropped }. A sitting step of a forms word answered here counts as a sitting of one question.
// Review stage: a word learned for the first time needs 5 and 5a (a forms word one sentence) and gets
// first("good"), or first("hard") after any wrong answer; a learned word (iv >= 1) is reviewed with one exercise.
// The first answer of a waking (clean) is the model's review; after a wrong one the word stays in the queue until
// an answer is right. A word that dropped out keeps its memory: completing the stage again is a later review.
export function answer(st, id, ex, correct, ctx) {
  const tr = trackOf(ctx, id);
  const T = TRACKS[tr];
  const { today, rng } = ctx;
  let e = st.progress[id];
  if (!e) e = st.progress[id] = fresh(st.tick);
  fit(e, tr, today);
  if (T.sittings.includes(e.s)) {
    const out = answerSlot(st, id, correct, ctx);
    return out.dropped ? out : { ...out, ...endSitting(st, id, correct, ctx) };
  }
  const out = count(st, id, e, ctx);

  if (correct) {
    if (e.s < T.review) {
      e.s = stepUp(tr, e.s);
      e.f = 0;
      e.at = st.tick + randInt(rng, ...GAP_OK);
      if (e.s === T.review) {
        if (tr === "word") e.p = 0; // a forms word keeps the right answers it had at step 7 (DESIGN 11.2)
        e.clean = true;
        out.entered = true;
      }
    } else {
      const forms = isFormsTrack(tr);
      if (forms) e.p = Math.min(FORMS_NEED, e.p + 1);
      else e.p |= ex === "5a" ? BIT_RECALL : BIT_GAP;
      const done = forms ? e.p >= formsNeed(e) : e.iv >= 1 ? e.p !== 0 : e.p === (BIT_GAP | BIT_RECALL);
      if (done) {
        out.completed = e.iv === 0 && !hasMemory(e) ? "first" : "later";
        if (!hasMemory(e)) remember(e, FS.first(e.w === 0 ? "good" : "hard"), today);
        else if (e.iv >= 1 && e.clean) reviewMemory(e, true, today);
        rest(e, today, ctx);
        e.p = 0;
        e.f = 0;
        e.clean = true;
      } else {
        e.at = st.tick + randInt(rng, ...GAP_OK);
      }
    }
  } else {
    if (e.s === T.review && e.iv >= 1 && e.clean && hasMemory(e)) reviewMemory(e, false, today);
    e.w += 1;
    e.f += 1;
    e.clean = false;
    e.at = st.tick + randInt(rng, ...GAP_BAD);
    if (e.f >= T.drop(e.s)) {
      if (e.s === T.review) {
        if (tr === "word") e.p = 0; // forms: the right answers of step 7 are kept
        e.iv = 0;
      }
      e.s = stepDown(tr, e.s);
      e.f = 0;
      out.dropped = true;
    }
  }
  return out;
}

// One answered exercise of a word: the counters every answer moves.
function count(st, id, e, { now = 0 }) {
  const out = { isNew: e.n === 0, entered: false, completed: null, dropped: false };
  st.tick += 1;
  st.last = id;
  e.n += 1;
  e.t = now;
  return out;
}

/* ---------------- sittings of a forms word (DESIGN 11.2) ---------------- */

// One question of a sitting (forms choice or forms typing): it counts as an exercise. A wrong one adds to the
// mistakes of the step; the FORMS_DROP-th moves the word one step down at once (`dropped`: the sitting ends).
export function answerSlot(st, id, correct, ctx) {
  const tr = trackOf(ctx, id);
  let e = st.progress[id];
  if (!e) e = st.progress[id] = fresh(st.tick);
  fit(e, tr, ctx.today);
  const out = count(st, id, e, ctx);
  if (correct) return out;
  e.w += 1;
  e.f += 1;
  e.clean = false;
  e.at = st.tick + randInt(ctx.rng, ...GAP_BAD);
  if (e.f >= TRACKS[tr].drop(e.s)) {
    e.s = stepDown(tr, e.s);
    e.f = 0;
    out.dropped = true;
  }
  return out;
}

// The end of a sitting in which every slot was answered once. All right: the step is passed. Otherwise the
// word comes back after the "wrong" gap and the whole sitting is repeated; its mistakes stay counted.
// Returns { passed, entered } (entered: the word reached its last step).
export function endSitting(st, id, allRight, ctx) {
  const tr = trackOf(ctx, id);
  const e = fit(st.progress[id], tr, ctx.today);
  const out = { passed: !!allRight, entered: false };
  if (!allRight) {
    e.at = st.tick + randInt(ctx.rng, ...GAP_BAD);
    return out;
  }
  e.s = stepUp(tr, e.s);
  e.f = 0;
  e.at = st.tick + randInt(ctx.rng, ...GAP_OK);
  if (e.s === TRACKS[tr].review) {
    e.clean = true;
    out.entered = true;
  }
  return out;
}

/* ---------------- RANDOM mode (DESIGN 6.4) ---------------- */

export function learnedIds(st, order) {
  return order.filter((id) => isLearned(st.progress[id]));
}

// A random learned word (not the one just shown, if there is another) and a random exercise of 5 / 5a; a forms
// word gets its step-8 exercise (a form in a sentence).
export function randomNext(st, { order, rng, track = null }) {
  const ids = learnedIds(st, order);
  if (!ids.length) return { done: true };
  const pool = ids.length > 1 ? ids.filter((id) => id !== st.last) : ids;
  const id = pool[Math.floor(rng() * pool.length)];
  const ex = rng() < 0.5 ? "5" : "5a";
  return { id, ex: isFormsTrack(trackOf({ track }, id)) ? "fs" : ex };
}

// A correct answer changes nothing in the schedule; a wrong one is a wrong review of the model (DESIGN 14.3) and
// sends the word back to the review stage, graded for this waking (clean = false): its next right answer rests
// it. `iv` keeps the days of the last rest.
export function randomAnswer(st, id, correct, { rng, now = 0, track = null, today = null }) {
  const e = fitMemory(st.progress[id], today);
  st.tick += 1;
  st.last = id;
  e.n += 1;
  e.t = now;
  if (correct) return { relearn: false };
  if (hasMemory(e)) reviewMemory(e, false, today);
  e.w += 1;
  Object.assign(e, {
    s: reviewOf(trackOf({ track }, id)),
    due: null,
    p: 0,
    f: 0,
    clean: false,
    at: st.tick + randInt(rng, ...GAP_BAD),
  });
  return { relearn: true };
}

/* ---------------- "I know this" and other word actions ---------------- */

// "I know this" (exercise screens and the word card): the word is learned at once, without an answer, with the
// memory state first("easy") and its rest (DESIGN 14.3). No exercise is counted (tick, n, w unchanged).
// A young word of the queue (introduced, steps 0–2, never learned) marked as known gives its place to the next
// new word in learning order at once, at step 0 and due now, when new words are left and the queue has room by
// the rule of next() (DESIGN 6.2). `ctx` ({ order, track }) is needed for that; without it no word replaces.
// `ctx.rng` spreads the rest (fuzz) and `ctx.target` sets it, as for any rest.
// Returns { prev, counted, added }: the previous entry (null if the word was new) for undoWord(), whether it
// counts as a newly learned word in the statistics (not if it was already learned), and the id of the word
// introduced in its place (or null).
export function markLearned(st, id, today, track = "word", ctx = null) {
  const old = st.progress[id];
  const prev = old ? { ...old } : null;
  const e = old || fresh(st.tick);
  Object.assign(e, { s: reviewOf(track), p: 0, f: 0, clean: true });
  remember(e, FS.first("easy"), today);
  rest(e, today, ctx);
  st.progress[id] = e;
  let added = null;
  const young = !!prev && isActive(prev) && prev.s <= 2 && prev.iv === 0;
  if (young && ctx?.order) {
    const [next] = newIds(st, ctx.order, 1);
    if (next !== undefined && activeIds(st, ctx.order).length < MAX_ACTIVE) {
      st.progress[next] = fresh(st.tick);
      added = next;
    }
  }
  return { prev, counted: !isLearned(prev), added };
}

// Puts a word back as it was before markLearned() (undo). `added`: the word introduced in its place; it goes
// again unless it was answered or `keep` (it is on the screen).
export function undoWord(st, id, prev, added = null, keep = false) {
  if (prev) st.progress[id] = { ...prev };
  else delete st.progress[id];
  if (added && !keep && st.progress[added]?.n === 0) delete st.progress[added];
}

// "Learn again": the word becomes new.
export function resetWord(st, id) {
  delete st.progress[id];
  if (st.last === id) st.last = null;
}

// Debug: put a word at a step (0..5, a forms word 0..7) and make it the next exercise. The word shown last is
// forgotten, so neither "never the word just shown" nor the turn-taking after a sentence (6.3) holds it back.
export function placeAt(st, id, s) {
  const e = st.progress[id] || fresh(st.tick);
  const lowest = Math.min(0, ...Object.values(st.progress).map((x) => x.at));
  Object.assign(e, { s, f: 0, p: 0, due: null, clean: true, at: lowest - 1 });
  st.progress[id] = e;
  st.last = null;
}

/* ---------------- summaries ---------------- */

// Word state for lists and statistics: new | learning | learned | mastered (a rest of MATURE_IV days or more).
export function wordStatus(e) {
  if (!e) return "new";
  if (e.iv >= MATURE_IV) return "mastered";
  if (e.iv >= 1) return "learned";
  return "learning";
}

// Queue summary for the home screen. steps: active words by level, the six buckets 0–5 of levelOf().
export function queueSummary(st, order, today, track = null) {
  const steps = Array(LEVEL_BUCKETS).fill(0);
  const r = { fresh: 0, steps, due: 0, resting: 0, tomorrow: 0, learned: 0, mastered: 0 };
  const tomorrow = addDays(today, 1);
  for (const id of order) {
    const e = st.progress[id];
    if (!e) {
      r.fresh++;
      continue;
    }
    if (e.iv >= 1) r.learned++;
    if (wordStatus(e) === "mastered") r.mastered++;
    if (e.due && e.due > today) {
      r.resting++;
      if (e.due <= tomorrow) r.tomorrow++;
    } else if (e.due) {
      r.due++; // its day has come, it wakes when the queue has room
    } else {
      const last = reviewOf(trackOf({ track }, id));
      r.steps[levelOf(trackOf({ track }, id), Math.min(e.s, last)).bucket]++;
      if (e.s >= last && e.iv >= 1) r.due++;
    }
  }
  r.active = r.steps.reduce((a, b) => a + b, 0);
  return r;
}
