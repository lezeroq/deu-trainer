// The learning engine (docs/design/DESIGN.md, section 6): which word comes next and what an answer does to it.
// Pure logic: no DOM, no storage, no clock. Randomness comes from the `rng` passed in (Math.random in the app,
// a seeded generator in tests and in tools/simulate.mjs), "today" is a "YYYY-MM-DD" string.
//
// Engine state:  { tick, last, progress }
//   tick      global exercise counter, +1 for every answered exercise
//   last      id of the word answered last (never shown twice in a row if anything else can be shown)
//   progress  id -> word state (see fresh() below and DESIGN 6.1)
// Context:       { order, today, rng }
//   order     ids of the enabled courses in learning order (rank); words outside it are ignored

// Tuned with tools/simulate.mjs against the targets of DESIGN section 9.
export const LOW_WATER = 5; // introduce new words when fewer young words (steps 0–2) than this are active
export const MAX_ACTIVE = 31; // never introduce new words while this many words are active
export const REVIEW_ROOM = 15; // due words wake only while fewer review-stage words than this are active
export const BATCH = 10; // new words introduced at once
export const GAP_OK = [8, 14]; // exercises until a word comes back after a correct answer
export const GAP_BAD = [20, 30]; // ... after a wrong answer
export const DROP_AFTER = 2; // wrong answers at one step that move a word one level down
export const MAX_IV = 5; // longest rest in days
export const REVIEW = 5; // the review stage (exercises 5 and 5a)
export const BIT_GAP = 1; // review stage: exercise 5 passed
export const BIT_RECALL = 2; // review stage: exercise 5a passed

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
export function wake(st, today, order = Object.keys(st.progress)) {
  const pos = posOf(order);
  const active = order.filter((id) => isActive(st.progress[id]));
  const reviewing = active.filter((id) => st.progress[id].s === REVIEW).length;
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
  for (const id of woken) Object.assign(st.progress[id], { due: null, s: REVIEW, p: 0, at: 0, clean: true, f: 0 });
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
export function exerciseFor(e, rng) {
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
export function next(st, { order, today, rng }) {
  wake(st, today, order);
  const pos = posOf(order);
  const introduced = [];
  let active = activeIds(st, order);
  const hasNew = () => order.some((id) => !st.progress[id]);

  // 1. Keep the young part of the queue filled.
  const young = active.filter((id) => st.progress[id].s <= 2).length;
  if (young < LOW_WATER && active.length < MAX_ACTIVE && hasNew()) {
    introduced.push(...introduce(st, order));
    active = activeIds(st, order);
  }

  const others = active.filter((id) => id !== st.last);
  const pick = (id) => ({ id, ex: exerciseFor(st.progress[id], rng), introduced });

  // 2. The earliest eligible word, never the one just shown.
  const eligible = others.filter((id) => st.progress[id].at <= st.tick);
  if (eligible.length) return pick(earliest(eligible, st, pos));

  // 3. Nothing is due yet: bring in new words if there is room.
  if (active.length < MAX_ACTIVE && hasNew()) {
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

// Applies an answer (DESIGN 6.2). `ex` is the exercise that was shown ("0".."5a").
// Returns what happened, for the statistics: { isNew, entered, completed: null | "first" | "later", dropped }.
export function answer(st, id, ex, correct, { today, rng, now = 0 }) {
  let e = st.progress[id];
  if (!e) e = st.progress[id] = fresh(st.tick);
  const out = { isNew: e.n === 0, entered: false, completed: null, dropped: false };
  st.tick += 1;
  st.last = id;
  e.n += 1;
  e.t = now;

  if (correct) {
    if (e.s < REVIEW) {
      e.s += 1;
      e.f = 0;
      e.at = st.tick + randInt(rng, ...GAP_OK);
      if (e.s === REVIEW) {
        e.p = 0;
        e.clean = true;
        out.entered = true;
      }
    } else {
      e.p |= ex === "5a" ? BIT_RECALL : BIT_GAP;
      if (e.p === (BIT_GAP | BIT_RECALL)) {
        out.completed = e.iv === 0 ? "first" : "later";
        e.iv = e.clean ? Math.min(MAX_IV, e.iv + 1) : Math.max(1, e.iv);
        e.due = addDays(today, e.iv);
        e.p = 0;
        e.f = 0;
        e.clean = true;
      } else {
        e.at = st.tick + randInt(rng, ...GAP_OK);
      }
    }
  } else {
    e.w += 1;
    e.f += 1;
    e.clean = false;
    e.at = st.tick + randInt(rng, ...GAP_BAD);
    if (e.f >= DROP_AFTER) {
      if (e.s === REVIEW) {
        e.p = 0;
        e.iv = 0;
      }
      e.s = Math.max(0, e.s - 1);
      e.f = 0;
      out.dropped = true;
    }
  }
  return out;
}

/* ---------------- RANDOM mode (DESIGN 6.4) ---------------- */

export function learnedIds(st, order) {
  return order.filter((id) => isLearned(st.progress[id]));
}

// A random learned word (not the one just shown, if there is another) and a random exercise of 5 / 5a.
export function randomNext(st, { order, rng }) {
  const ids = learnedIds(st, order);
  if (!ids.length) return { done: true };
  const pool = ids.length > 1 ? ids.filter((id) => id !== st.last) : ids;
  const id = pool[Math.floor(rng() * pool.length)];
  return { id, ex: rng() < 0.5 ? "5" : "5a" };
}

// A correct answer changes nothing in the schedule; a wrong one sends the word back to the review stage.
export function randomAnswer(st, id, correct, { rng, now = 0 }) {
  const e = st.progress[id];
  st.tick += 1;
  st.last = id;
  e.n += 1;
  e.t = now;
  if (correct) return { relearn: false };
  e.w += 1;
  Object.assign(e, {
    s: REVIEW,
    due: null,
    p: 0,
    f: 0,
    clean: false,
    iv: Math.max(1, e.iv - 1),
    at: st.tick + randInt(rng, ...GAP_BAD),
  });
  return { relearn: true };
}

/* ---------------- "I know this" and other word actions ---------------- */

// "I know this" (exercise screens and the word card): the word is learned at once, without an answer, as if
// it had completed the review stage with the longest interval. No exercise is counted (tick, n, w unchanged).
// Returns { prev, counted }: the previous entry (null if the word was new) for undoWord(), and whether it
// counts as a newly learned word in the statistics (not if it was already learned).
export function markLearned(st, id, today) {
  const old = st.progress[id];
  const prev = old ? { ...old } : null;
  const e = old || fresh(st.tick);
  Object.assign(e, { s: REVIEW, p: 0, f: 0, clean: true, iv: MAX_IV, due: addDays(today, MAX_IV) });
  st.progress[id] = e;
  return { prev, counted: !isLearned(prev) };
}

// Puts a word back as it was before markLearned() (undo).
export function undoWord(st, id, prev) {
  if (prev) st.progress[id] = { ...prev };
  else delete st.progress[id];
}

// "Learn again": the word becomes new.
export function resetWord(st, id) {
  delete st.progress[id];
  if (st.last === id) st.last = null;
}

// Debug: put a word at a step (0..5) and make it the next exercise.
export function placeAt(st, id, s) {
  const e = st.progress[id] || fresh(st.tick);
  const lowest = Math.min(0, ...Object.values(st.progress).map((x) => x.at));
  Object.assign(e, { s, f: 0, p: 0, due: null, clean: true, at: lowest - 1 });
  st.progress[id] = e;
  if (st.last === id) st.last = null;
}

/* ---------------- summaries ---------------- */

// Word state for lists and statistics: new | learning | learned | mastered (resting or reviewing).
export function wordStatus(e) {
  if (!e) return "new";
  if (e.iv >= MAX_IV) return "mastered";
  if (e.iv >= 1) return "learned";
  return "learning";
}

// Queue summary for the home screen.
export function queueSummary(st, order, today) {
  const r = { fresh: 0, steps: [0, 0, 0, 0, 0, 0], due: 0, resting: 0, tomorrow: 0, learned: 0, mastered: 0 };
  const tomorrow = addDays(today, 1);
  for (const id of order) {
    const e = st.progress[id];
    if (!e) {
      r.fresh++;
      continue;
    }
    if (e.iv >= 1) r.learned++;
    if (e.iv >= MAX_IV) r.mastered++;
    if (e.due && e.due > today) {
      r.resting++;
      if (e.due <= tomorrow) r.tomorrow++;
    } else if (e.due) {
      r.due++; // its day has come, it wakes when the queue has room
    } else {
      r.steps[e.s]++;
      if (e.s === REVIEW && e.iv >= 1) r.due++;
    }
  }
  r.active = r.steps.reduce((a, b) => a + b, 0);
  return r;
}
