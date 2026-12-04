// Drills: practice by topic (DESIGN 12). A drill asks one topic over words already learned, outside the schedule:
// nothing here touches the learning state. Pure: no DOM, storage or clock; randomness comes in as `rng`.
//
// A topic is one entry of TOPICS: { id, items(words, progress), exercise(item) }.
//   items(words, progress)  what can be asked: [{ key, id, weight, ... }] over the learned words (`iv >= 1`) of
//                           `words` (the enabled words as the app builds them: { id, w, a, conj, ... }), by
//                           their state in `progress` (engine.ts). key: the item's record key, the word's progress
//                           key ("<set id>:<word id>"), for `forms` plus "|<slot>"; id: the word; weight: the
//                           topic's own factor in the draw (12.2), 1 when absent. Further fields belong to the
//                           topic (`slot` for forms) and reach the exercise with the item.
//   exercise(item)          the id of the exercise that shows the item, as the app's exercises are named ("art":
//                           the article exercise; "ft": forms typing, as level 4a). The app builds it with the
//                           item, so it can ask that item.
// The name a topic is shown with is "drill.<id>" in i18n.js; no other code names a topic id.
//
// Records, stored per topic and key (store.js, part "drills"): { n, w, d, x }: answers, wrong answers, the day of
// the last answer, x = 1 when the last answer was wrong.
import { isLearned, randInt } from "../../src/domain/engine.ts";
import { ART, hasArticleExercise } from "../../src/domain/exercises.ts";
import { conjSlots, irregularSlots, isFormsWord } from "../../src/domain/forms.ts";

export const DRILL_MIN = 5; // items a topic needs before it can be started
export const BACK_GAP = [3, 6]; // an item answered wrong comes back after this many other items
export const MISSED = 4; // weight factor: the last answer, in an earlier run, was wrong
export const FRESH = 2; // weight factor: never asked
export const IRREGULAR = 3; // weight factor of the forms topic: an irregular slot (DESIGN 11.3)

const learned = (words, progress) => words.filter((w) => isLearned(progress[w.id]));

export const TOPICS = [
  {
    // a learned noun with an article: the article exercise (DESIGN 13) asks it
    id: "articles",
    items: (words, progress) =>
      learned(words, progress)
        .filter(hasArticleExercise)
        .map((w) => ({ key: w.id, id: w.id, weight: 1 })),
    exercise: () => ART,
  },
  {
    // every slot of a learned verb with `conj`, regular ones too: the present tense as a whole
    id: "forms",
    items: (words, progress) =>
      learned(words, progress)
        .filter(isFormsWord)
        .flatMap((w) => {
          const irr = irregularSlots(w);
          return conjSlots(w.conj).map((slot) => ({
            key: `${w.id}|${slot}`,
            id: w.id,
            slot,
            weight: irr.includes(slot) ? IRREGULAR : 1,
          }));
        }),
    exercise: () => "ft",
  },
];

export const topicById = (id) => TOPICS.find((t) => t.id === id) ?? null;

// The topics with their items: [{ topic, items }], in registry order.
export const topicItems = (words, progress) => TOPICS.map((topic) => ({ topic, items: topic.items(words, progress) }));

// What the Drills screen shows of a topic: items, words covered, items whose last answer was wrong, and whether
// there are enough items to start it.
export function summary(items, records = {}) {
  return {
    items: items.length,
    words: new Set(items.map((it) => it.id)).size,
    missed: items.filter((it) => records[it.key]?.x === 1).length,
    open: items.length >= DRILL_MIN,
  };
}

/* ---------------- what is asked next (DESIGN 12.2) ---------------- */

// The state of one run: items answered, the last item, and the items answered wrong waiting to come back
// ({ key, at }: due once `pos` reaches `at`).
export const newRun = () => ({ pos: 0, last: null, back: [] });

// Rule 2: 1, ×4 when the last answer (of an earlier run) was wrong, ×2 when never asked, × the topic's weight.
export function weightOf(item, rec) {
  return (item.weight ?? 1) * (rec?.x === 1 ? MISSED : 1) * (!rec || rec.n === 0 ? FRESH : 1);
}

function draw(pool, records, rng) {
  const ws = pool.map((it) => weightOf(it, records[it.key]));
  let r = rng() * ws.reduce((a, b) => a + b, 0);
  for (let i = 0; i < pool.length; i++) {
    r -= ws[i];
    if (r < 0) return pool[i];
  }
  return pool[pool.length - 1];
}

// The next item, or null when there is none. 1: an item answered wrong in this run whose turn has come (the
// earliest first); 2: otherwise one drawn by weight, the items waiting to come back left out; 3: never the item
// just shown nor another item of the same word (in forms: the same verb), unless nothing else is left.
export function nextItem(items, records, run, rng) {
  if (!items.length) return null;
  const last = run.last;
  const otherWord = (it) => !last || (it.key !== last.key && it.id !== last.id);
  const notLast = (it) => !last || it.key !== last.key;
  const byKey = new Map(items.map((it) => [it.key, it]));
  const due = run.back
    .filter((b) => b.at <= run.pos && byKey.has(b.key))
    .sort((a, b) => a.at - b.at)
    .map((b) => byKey.get(b.key))
    .find(otherWord);
  if (due) return due;
  const waiting = new Set(run.back.map((b) => b.key));
  for (const ok of [(it) => !waiting.has(it.key) && otherWord(it), otherWord, notLast]) {
    const pool = items.filter(ok);
    if (pool.length) return draw(pool, records, rng);
  }
  return draw(items, records, rng);
}

// After an answer: the run moves on; an item answered wrong comes back after 3 to 6 other items (again after
// every wrong answer), one answered right leaves the waiting list.
export function noteAnswer(run, item, correct, rng) {
  run.pos += 1;
  run.last = { key: item.key, id: item.id };
  run.back = run.back.filter((b) => b.key !== item.key);
  if (!correct) run.back.push({ key: item.key, at: run.pos + randInt(rng, ...BACK_GAP) });
}

/* ---------------- what an answer does (DESIGN 12.3) ---------------- */

// Updates the record of an item in `drills` (the stored part: topic id -> key -> record) and returns it.
export function record(drills, topicId, key, correct, day) {
  const recs = drills[topicId] || (drills[topicId] = {});
  const r = recs[key] || { n: 0, w: 0, d: day, x: 0 };
  recs[key] = { n: r.n + 1, w: r.w + (correct ? 0 : 1), d: day, x: correct ? 0 : 1 };
  return recs[key];
}
