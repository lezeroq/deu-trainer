// Plays a virtual learner over many days against the real engine (src/domain/engine.ts) and the built word list,
// and prints the numbers DESIGN section 9 sets targets for. Needs a build in dist/ (`make simulate` builds it).
// By hand it runs through the .ts hook, as every tools script: node --import ./tools/ts-register.mjs tools/simulate.mjs
//
// Usage: node tools/simulate.mjs [--per-day 150] [--acc 0.9 | --acc-levels 1,.97,.95,.9,.9,.85,.8]
//                                [--days 200] [--seed 1] [--sets a1-core,a1-extra] [--quiet]
//                                [--web dist]  (the build to read: <web>/deu-trainer/data/sets/)
//                                [--set-file sets/kurs.json]  (an added set, enabled, before the built-in ones)
//   --acc         probability of a correct answer on every level except the card (level 0 is always "correct")
//   --acc-levels  per level 0,1,2,3,4,5,5a; the forms exercises of verbs (DESIGN 11) use --acc-forms
//   --acc-forms   per forms exercise fc,ft,fs (forms choice, forms typing: each question; form in a sentence)
//   --sets        the enabled built-in sets (default: the sets that are on by default); their order comes from
//                 the order numbers of their groups
//   --target      the target of the review schedule (DESIGN 14.1): 0.95 (default), 0.93 or 0.9
//   --forget      memory of the learner (DESIGN 14.7): the first answer of a review is right with the chance of
//                 recall of the model for the days since the last review, with a true stability of the model's
//                 times this factor (1 by default; 0.7: a learner who forgets faster than the parameters assume)
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import * as E from "../src/domain/engine.ts";
import * as FS from "../src/domain/fsrs.ts";
import * as SE from "../src/domain/sets.ts";
import * as F from "../src/domain/forms.ts";

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .join(" ")
    .split(/\s*--/)
    .filter(Boolean)
    .map((a) => {
      const [k, ...v] = a.split(/\s+/);
      return [k, v.join(" ") || true];
    }),
);
if (args.help) {
  console.log(
    fs
      .readFileSync(new URL(import.meta.url))
      .toString()
      .split("\n")
      .slice(0, 16)
      .join("\n"),
  );
  process.exit(0);
}
const PER_DAY = +(args["per-day"] || 150);
const DAYS = +(args.days || 200);
const SEED = +(args.seed || 1);
const TARGET = +(args.target || E.TARGET);
const FORGET = +(args.forget || 1);
const LEVELS = ["0", "1", "2", "3", "4", "5", "5a"];
const acc = Object.fromEntries(
  LEVELS.map((l, i) => {
    if (args["acc-levels"]) return [l, +String(args["acc-levels"]).split(",")[i]];
    return [l, l === "0" ? 1 : +(args.acc || 0.9)];
  }),
);
acc["0"] = 1;
for (const [i, l] of ["fc", "ft", "fs"].entries())
  acc[l] = args["acc-forms"] ? +String(args["acc-forms"]).split(",")[i] : +(args.acc || 0.9);
// A sentence card's (DESIGN 15.2) and a past card's (16.2) exercises are answered as the word's level they are like:
// a choice as 1, the word order as 2, the blanks as 3, the first letters as 4, a typed sentence or form as 5a.
const LIKE = { sc: "1", so: "2", sg: "3", sh: "4", sw: "5a", pc: "1", pp: "1", pt: "5a", pf: "5a" };
for (const [ex, l] of Object.entries(LIKE)) acc[ex] = acc[l];

// The built word sets, in the learning order the app builds (DESIGN 10.5) from the enabled sets.
const dir = args.web
  ? pathToFileURL(path.resolve(String(args.web), "deu-trainer/data/sets") + "/")
  : new URL("../dist/deu-trainer/data/sets/", import.meta.url);
const index = JSON.parse(fs.readFileSync(new URL("index.json", dir)));
const enabled = args.sets ? String(args.sets).split(",") : index.filter((s) => s.default).map((s) => s.id);
const sets = enabled.map((id) => {
  const entry = index.find((s) => s.id === id);
  if (!entry) throw new Error(`no built-in set ${id}`);
  const res = SE.checkSet(JSON.parse(fs.readFileSync(new URL(entry.file, dir))));
  if (!res.set) throw new Error(`set ${id} does not pass the check`);
  return res.set;
});
if (args["set-file"]) {
  const res = SE.parseSet(fs.readFileSync(String(args["set-file"]), "utf8"));
  if (!res.set) throw new Error(`${args["set-file"]} does not pass the check: ${JSON.stringify(res.problems)}`);
  sets.unshift(res.set);
  enabled.unshift(res.set.id);
}
const rows = SE.orderedWords(sets);
const order = rows.map((r) => r.uid);
const goal = new Set(order.filter((id) => SE.splitUid(id).set === enabled[0])); // the first set, e.g. core
// The path of each word, as the app gives it (forms.trackOfWord: a verb with conj, a past card, a sentence card or a
// word); slotsOf: the number of persons asked in the sittings (forms.drillSlots: a vowel-change verb only du, or du
// and er; a past card its irregular Präteritum persons). kindOf: regular / vowel change / other, for the report.
const slotsOf = new Map(rows.map((r) => [r.uid, F.drillSlots(r.word).length]));
const kindOf = new Map(
  rows.map((r) => [r.uid, F.isRegularVerb(r.word) ? "regular" : F.vowelChange(r.word) ? "vowel change" : "other"]),
);
const hasForms = new Set(rows.filter((r) => F.isFormsWord(r.word)).map((r) => r.uid));
const tracks = new Map(rows.map((r) => [r.uid, F.trackOfWord(r.word)]));
const track = (id) => tracks.get(id) ?? "word";
const formsWords = order.filter((id) => hasForms.has(id));

const rng = E.seeded(SEED);
const learner = E.seeded(SEED * 7919 + 1);
const st = E.newState();
let day = "2026-01-05"; // a Monday

// per-exercise trace
let exIdx = 0;
const lastShown = new Map();
const introducedAt = new Map(); // id -> exercise index of its first exercise
const exercisesOf = new Map(); // id -> exercises until its first rest
const toFirstRest = []; // exercises a word needed to reach its first rest
const lastSentence = new Map(); // forms word -> exercise index of its last sentence (level 5) while learned
const sentenceGaps = []; // exercises between two sentences of one verb
const formsToFirstRest = []; // ... a forms word (DESIGN 11.2)
let repeats = 0,
  repeatsSmallQueue = 0,
  backToBack = 0;
let runNoNew = 0,
  longestNoNew = 0,
  newWhileLeft = 0,
  exWhileLeft = 0;
const activeSizes = [];
let goalDay = null;
const daily = [];
const everLearned = new Set();
const dueOf = new Map(); // id -> the day its review was due (set when a review stage completes)
const lateness = []; // { d: day index, late: days between a review's due day and the day it was shown }
let stalledDays = 0;
let reviewsAsked = 0, // the first answer of a review of a learned word (DESIGN 14.3)
  reviewsRight = 0;

const activeCount = () => order.filter((id) => E.isActive(st.progress[id], 0)).length;
// `now` 0: the learner never puts a card off (DESIGN 17), and every `t` stays 0 as before
const ctxOf = (day) => ({ order, today: day, rng, track, target: TARGET, now: 0 });
// Whether the learner answers right: a review's first answer (a learned word, not yet graded in this waking) by
// the memory of DESIGN 14.7, every other answer by the accuracy of its level.
function answers(id, ex, day) {
  const e = st.progress[id];
  if (!(e.intervalDays >= 1 && e.clean && E.hasMemory(e))) return learner() < acc[ex];
  const right = learner() < FS.recall(E.daysBetween(e.lastReviewDay, day), e.stability * FORGET);
  reviewsAsked++;
  if (right) reviewsRight++;
  return right;
}
// A sitting of a forms word: every slot once (each question an exercise), the third mistake of the step ends it.
// Returns { done: exercises used, res } like engine.answer().
function sitting(id, ex, day, left) {
  const n = Math.min(slotsOf.get(id), left);
  let allRight = true;
  for (let q = 0; q < n; q++) {
    const right = learner() < acc[ex];
    allRight &&= right;
    const res = E.answerSlot(st, id, right, ctxOf(day));
    if (res.dropped) return { done: q + 1, res };
  }
  if (n < slotsOf.get(id)) return { done: n, res: {} }; // the day ended in the middle: asked again later
  return { done: n, res: E.endSitting(st, id, allRight, ctxOf(day)) };
}

for (let d = 0; d < DAYS; d++) {
  let done = 0,
    sentences = 0,
    reviews = 0,
    fresh = 0,
    learnedToday = 0;
  const newLeftAtStart = order.some((id) => !st.progress[id]);
  lastShown.clear(); // a night lies between two days: only repeats within one day count
  for (; done < PER_DAY; done++) {
    const pick = E.next(st, ctxOf(day));
    if (pick.done) break;
    const { id, ex } = pick;
    const newLeft = order.some((w) => !st.progress[w] || st.progress[w].answers === 0);
    const act = activeCount();
    // repeats within 5 exercises
    if (lastShown.has(id) && exIdx - lastShown.get(id) <= 5) {
      if (act >= 6) repeats++;
      else repeatsSmallQueue++;
      if (exIdx - lastShown.get(id) === 1) backToBack++;
    }
    lastShown.set(id, exIdx);
    const isNew = st.progress[id].answers === 0;
    if (newLeft) {
      exWhileLeft++;
      activeSizes.push(act);
      if (isNew) {
        newWhileLeft++;
        runNoNew = 0;
      } else longestNoNew = Math.max(longestNoNew, ++runNoNew);
    }
    if (isNew) {
      introducedAt.set(id, exIdx);
      exercisesOf.set(id, 0);
      fresh++;
    }
    if (exercisesOf.has(id)) exercisesOf.set(id, exercisesOf.get(id) + 1);
    if (st.progress[id].intervalDays >= 1) reviews++; // an exercise of a learned word: a review or its repeat after a mistake
    if (ex === "fs") {
      sentences++;
      // distance between two sentences of one verb while it is learned (not in a review)
      if (st.progress[id].intervalDays === 0) {
        if (lastSentence.has(id)) sentenceGaps.push(exIdx - lastSentence.get(id));
        lastSentence.set(id, exIdx);
      }
    }
    if (dueOf.has(id)) {
      lateness.push({ d: d + 1, late: E.daysBetween(dueOf.get(id), day) });
      dueOf.delete(id);
    }
    let res;
    if (ex === "fc" || ex === "ft") {
      const r = sitting(id, ex, day, PER_DAY - done);
      res = r.res;
      done += r.done - 1;
      exIdx += r.done - 1;
      if (newLeft && !isNew) longestNoNew = Math.max(longestNoNew, (runNoNew += r.done - 1));
      if (exercisesOf.has(id)) exercisesOf.set(id, exercisesOf.get(id) + r.done - 1);
    } else res = E.answer(st, id, ex, answers(id, ex, day), ctxOf(day));
    if (res.completed) {
      dueOf.set(id, st.progress[id].due);
      everLearned.add(id);
    }
    if (res.completed === "first" && exercisesOf.has(id)) {
      if (hasForms.has(id)) formsToFirstRest.push({ id, n: exercisesOf.get(id) });
      else toFirstRest.push(exercisesOf.get(id));
      exercisesOf.delete(id);
      learnedToday++;
    }
    exIdx++;
  }
  const q = E.queueSummary(st, order, day, track, 0);
  daily.push({
    day: d + 1,
    done,
    sentences,
    fresh,
    reviews,
    learnedToday,
    active: q.active,
    due: q.due,
    resting: q.resting,
    learned: q.learned,
    newLeft: q.fresh,
  });
  if (newLeftAtStart && fresh === 0) stalledDays++;
  if (goalDay === null && [...goal].every((id) => everLearned.has(id))) goalDay = d + 1;
  day = E.addDays(day, 1);
}

const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
const pct = (a, p) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN;
};
const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : "–");

console.log(
  `learner: ${PER_DAY} exercises/day, accuracy ${LEVELS.map((l) => `${l}:${acc[l]}`).join(" ")}, seed ${SEED}, ${DAYS} days`,
);
console.log(
  `sets: ${enabled.join(" + ")} (${order.length} words, ${formsWords.length} with forms), goal = ${enabled[0]} (${goal.size} words)`,
);
console.log(
  `engine: LOW_WATER ${E.LOW_WATER}, MAX_ACTIVE ${E.MAX_ACTIVE}, BATCH ${E.BATCH}, GAP_OK ${E.GAP_OK.join("..")}, GAP_BAD ${E.GAP_BAD.join("..")}`,
);
console.log("");
console.log(
  `exercises per word to its first rest: mean ${f1(avg(toFirstRest))}, median ${pct(toFirstRest, 0.5)}, p90 ${pct(toFirstRest, 0.9)}  (target 8–10 at 90 %)`,
);
if (formsWords.length) {
  const all = formsToFirstRest.map((x) => x.n);
  console.log(
    `exercises per forms word to its first rest: mean ${f1(avg(all))}, median ${pct(all, 0.5)}, p90 ${pct(all, 0.9)}, ${all.length} of ${formsWords.length} words  (sittings count each question)`,
  );
  for (const k of ["regular", "vowel change", "other"]) {
    const ns = formsToFirstRest.filter((x) => kindOf.get(x.id) === k).map((x) => x.n);
    if (ns.length)
      console.log(
        `  ${k}: ${formsWords.filter((id) => kindOf.get(id) === k).length} words, median ${pct(ns, 0.5)}, p90 ${pct(ns, 0.9)} exercises`,
      );
  }
}
console.log(
  `new words per 100 exercises while new words are left: ${f1((100 * newWhileLeft) / Math.max(1, exWhileLeft))}`,
);
console.log(`longest run without a new word while new words are left: ${longestNoNew} exercises`);
console.log(`days with new words left but none started: ${stalledDays}`);
console.log(
  `repeats within 5 exercises: ${repeats} with a queue of 6+ words (target 0), ${repeatsSmallQueue} with a smaller queue; back to back: ${backToBack}`,
);
console.log(
  `active queue while new words are left: min ${Math.min(...activeSizes)}, p10 ${pct(activeSizes, 0.1)}, median ${pct(activeSizes, 0.5)}, p90 ${pct(activeSizes, 0.9)}, max ${Math.max(...activeSizes)}  (target 15–40)`,
);
console.log(`days until every ${enabled[0]} word is learned once: ${goalDay ?? `not within ${DAYS} days`}`);
{
  const shares = daily.slice(0, goalDay ?? DAYS).map((r) => (100 * r.sentences) / Math.max(1, r.done));
  console.log(
    `share of form-in-a-sentence exercises per day until then: median ${Math.round(pct(shares, 0.5))} %, p90 ${Math.round(pct(shares, 0.9))} %, max ${Math.round(Math.max(...shares))} %`,
  );
}
if (formsWords.length) {
  console.log(
    `sentences of a verb being learned: median ${pct(sentenceGaps, 0.5)}, p90 ${pct(sentenceGaps, 0.9)} exercises apart`,
  );
  console.log(
    `days 1–10, new words / share of level-5 sentences / active queue: ${daily
      .slice(0, 10)
      .map((r) => `${r.fresh}/${Math.round((100 * r.sentences) / Math.max(1, r.done))}%/${r.active}`)
      .join("  ")}`,
  );
}
// The review schedule (DESIGN 14.7): reviews a day, how many were right, how late they came, the rests at the end.
{
  const lateLine = (rows, label) => {
    const late = rows.map((r) => r.late);
    return `${label}: ${late.length} reviews, on their day ${f1((100 * late.filter((x) => x <= 0).length) / Math.max(1, late.length))} %, late by mean ${f1(avg(late))} days, p90 ${pct(late, 0.9)}, max ${late.length ? Math.max(...late) : "–"}`;
  };
  const revAvg = (from, to = DAYS) => f1(avg(daily.slice(from, to).map((r) => r.reviews)));
  console.log("");
  console.log(
    `review schedule: target ${TARGET}, forget ${FORGET}; REVIEW_ROOM ${E.REVIEW_ROOM}, MAX_IV ${E.MAX_IV}, mastered at ${E.MATURE_IV} days`,
  );
  console.log(
    `reviews answered right at the first answer: ${f1((100 * reviewsRight) / Math.max(1, reviewsAsked))} % of ${reviewsAsked}`,
  );
  const months = [];
  for (let m = 0; m * 30 < DAYS; m++) months.push(`${m + 1}: ${revAvg(m * 30, Math.min(DAYS, m * 30 + 30))}`);
  console.log(`reviews a day (exercises of learned words) by month of 30 days: ${months.join("  ")}`);
  console.log(
    `reviews a day on average: month 1 ${revAvg(0, 30)}, after day 90 ${revAvg(90)}, after day 180 ${revAvg(180)}`,
  );
  console.log(lateLine(lateness, "reviews shown, all"));
  if (goalDay !== null)
    console.log(
      lateLine(
        lateness.filter((r) => r.d > goalDay),
        `  after day ${goalDay}`,
      ),
    );
  const last = daily.at(-1);
  console.log(`at the end: ${last.due} reviews waiting past their day, ${last.resting} words resting`);
  const BUCKETS = [1, 3, 7, 14, 21, 45, 90, E.MAX_IV + 1];
  const learned = order.map((id) => st.progress[id]).filter(E.isLearned);
  const byRest = BUCKETS.slice(0, -1).map((lo, i) => {
    const hi = BUCKETS[i + 1] - 1;
    return `${lo}–${hi}: ${learned.filter((e) => e.intervalDays >= lo && e.intervalDays <= hi).length}`;
  });
  console.log(`learned words by their rest in days at the end: ${byRest.join("  ")}`);
}
if (!args.quiet) {
  console.log("\nday  done  new    reviews  learned  active  due-waiting  resting  learned-total  new-left");
  for (const r of daily) {
    if (r.day <= 10 || r.day % 10 === 0 || r.day === goalDay)
      console.log(
        [r.day, r.done, r.fresh, r.reviews, r.learnedToday, r.active, r.due, r.resting, r.learned, r.newLeft]
          .map((x, i) => String(x).padStart([3, 5, 4, 10, 8, 7, 12, 8, 14, 9][i]))
          .join(" "),
      );
  }
}
