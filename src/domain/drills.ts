// Drills: practice by topic (DESIGN 12). A drill asks one topic over words already learned, outside the schedule:
// nothing here touches the learning state. Pure: no DOM, storage or clock; randomness comes in as `rng`.
//
// A topic is one entry of TOPICS: { id, items(words, progress), exercise(item) }.
//   items(words, progress)  what can be asked: [{ key, id, weight, ... }] over the learned words
//                           (`intervalDays >= 1`) of `words` (the enabled words as the app builds them:
//                           { id, w, a, conj, ... }), by their state in `progress` (engine.ts). key: the item's record key, the word's progress
//                           key ("<set id>:<word id>"), for `forms` plus "|<slot>" (a slot of the present, or of
//                           a past card's Präteritum); id: the word; weight: the
//                           topic's own factor in the draw (12.2), 1 when absent. Further fields belong to the
//                           topic (`slot` for forms) and reach the exercise with the item.
//   exercise(item)          the id of the exercise that shows the item, as the app's exercises are named ("art":
//                           the article exercise; "ft": forms typing, as level 4a). The app builds it with the
//                           item, so it can ask that item.
//   wordOf(key)             the word of an item key (skills.ts counts the distinct words a topic asked).
// The name a topic is shown with is "drill.<id>" in src/i18n/; no other code names a topic id.
//
// Records, stored per topic and key (src/data/store.ts, part "drills"): { answers, wrongAnswers, lastDay, lastWrong }
// (stored as { n, w, d, x }), lastWrong = 1 when the last answer was wrong.
import { isLearned, randInt } from "./engine.ts";
import { ART, hasArticleExercise } from "./exercises.ts";
import type { ExerciseId } from "./exercises.ts";
import { conjSlots, irregularSlots, isFormsWord, isPast, pretIrregularSlots } from "./forms.ts";
import type { Conj, DrillRecord, Drills, Progress, Rng, Slot, Word } from "./types.ts";

// What a topic reads of a word: the app's Word, or a part of it (the tests' words of a topic have no `pos`); `pret` a
// past card's Präteritum (DESIGN 16.1).
export type DrillWord = Pick<Word, "id" | "w"> & {
  pos?: string;
  a?: readonly string[] | null;
  conj?: Conj | null;
  pret?: Conj | null;
};
// What a topic can ask (items): its record key, the word, its weight in the draw; `slot` belongs to forms.
export interface DrillItem {
  key: string;
  id: string;
  weight?: number; // absent: 1
  slot?: Slot;
}
// A topic of the registry (TOPICS).
export interface Topic {
  id: string;
  items: (words: readonly DrillWord[], progress: Progress) => DrillItem[];
  exercise: (item: DrillItem) => ExerciseId;
  wordOf: (key: string) => string;
}
// The records of one topic (the stored `drills` of a topic id): item key -> record.
type Records = Record<string, DrillRecord>;
// The state of one run (newRun).
export interface DrillRun {
  pos: number;
  last: { key: string; id: string } | null;
  back: { key: string; at: number }[];
}

export const DRILL_MIN = 5; // items a topic needs before it can be started
export const BACK_GAP: [number, number] = [3, 6]; // an item answered wrong comes back after this many other items
export const MISSED = 4; // weight factor: the last answer, in an earlier run, was wrong
export const FRESH = 2; // weight factor: never asked
export const IRREGULAR = 3; // weight factor of the forms topic: an irregular slot (DESIGN 11.3)

const learned = <T extends { id: string }>(words: readonly T[], progress: Progress): T[] =>
  words.filter((w) => isLearned(progress[w.id]));

export const TOPICS: Topic[] = [
  {
    // a learned noun with an article: the article exercise (DESIGN 13) asks it
    id: "articles",
    items: (words, progress) =>
      learned(words, progress)
        // a word without `pos` is no noun: hasArticleExercise reads it as absent
        .filter(hasArticleExercise as (w: DrillWord) => boolean)
        .map((w) => ({ key: w.id, id: w.id, weight: 1 })),
    exercise: () => ART,
    wordOf: (key) => key,
  },
  {
    // every slot of a learned verb with `conj`, regular ones too: the present tense as a whole; and every Präteritum
    // slot of a learned past card (DESIGN 16.2), its key the same shape (the past card's progress key and the slot)
    id: "forms",
    items: (words, progress) =>
      learned(words, progress)
        .filter((w) => isPast(w) || isFormsWord(w))
        .flatMap((w) => {
          const past = isPast(w);
          const irr = past ? pretIrregularSlots(w) : irregularSlots(w);
          return conjSlots(past ? w.pret : w.conj).map((slot) => ({
            key: `${w.id}|${slot}`,
            id: w.id,
            slot,
            weight: irr.includes(slot) ? IRREGULAR : 1,
          }));
        }),
    exercise: () => "ft",
    wordOf: (key) => key.slice(0, key.lastIndexOf("|")),
  },
];

// What an answer of learning or RANDOM checked explicitly, as the item of a topic (skills.ts, DESIGN 24): the article
// picked at levels 3, 4 and 5a is the `articles` item of the word; a slot of a sitting the `forms` item of that slot.
export const articleItem = (id: string): { topic: string; key: string } => ({ topic: "articles", key: id });
export const slotItem = (id: string, slot: Slot): { topic: string; key: string } => ({
  topic: "forms",
  key: `${id}|${slot}`,
});

export const topicById = (id: string | null | undefined): Topic | null => TOPICS.find((t) => t.id === id) ?? null;

// The topics with their items: [{ topic, items }], in registry order.
export const topicItems = (words: readonly DrillWord[], progress: Progress): { topic: Topic; items: DrillItem[] }[] =>
  TOPICS.map((topic) => ({ topic, items: topic.items(words, progress) }));

// What the Drills screen shows of a topic: items, words covered, items whose last answer was wrong, and whether
// there are enough items to start it.
export function summary(
  items: readonly DrillItem[],
  records: Records = {},
): { items: number; words: number; missed: number; open: boolean } {
  return {
    items: items.length,
    words: new Set(items.map((it) => it.id)).size,
    missed: items.filter((it) => records[it.key]?.lastWrong === 1).length,
    open: items.length >= DRILL_MIN,
  };
}

/* ---------------- what is asked next (DESIGN 12.2) ---------------- */

// The state of one run: items answered, the last item, and the items answered wrong waiting to come back
// ({ key, at }: due once `pos` reaches `at`).
export const newRun = (): DrillRun => ({ pos: 0, last: null, back: [] });

// Rule 2: 1, ×4 when the last answer (of an earlier run) was wrong, ×2 when never asked, × the topic's weight.
export function weightOf(item: DrillItem, rec: DrillRecord | null | undefined): number {
  return (item.weight ?? 1) * (rec?.lastWrong === 1 ? MISSED : 1) * (!rec || rec.answers === 0 ? FRESH : 1);
}

function draw<T extends DrillItem>(pool: readonly T[], records: Records, rng: Rng): T {
  const ws = pool.map((it) => weightOf(it, records[it.key]));
  let r = rng() * ws.reduce((a, b) => a + b, 0);
  for (let i = 0; i < pool.length; i++) {
    r -= ws[i]!;
    if (r < 0) return pool[i]!;
  }
  return pool[pool.length - 1]!; // never empty: the callers draw from a pool with items
}

// The next item, or null when there is none. 1: an item answered wrong in this run whose turn has come (the
// earliest first); 2: otherwise one drawn by weight, the items waiting to come back left out; 3: never the item
// just shown nor another item of the same word (in forms: the same verb), unless nothing else is left.
export function nextItem<T extends DrillItem>(
  items: readonly T[],
  records: Records,
  run: DrillRun,
  rng: Rng,
): T | null {
  if (!items.length) return null;
  const last = run.last;
  const otherWord = (it: T) => !last || (it.key !== last.key && it.id !== last.id);
  const notLast = (it: T) => !last || it.key !== last.key;
  const byKey = new Map(items.map((it) => [it.key, it]));
  const due = run.back
    .filter((b) => b.at <= run.pos && byKey.has(b.key))
    .sort((a, b) => a.at - b.at)
    .map((b) => byKey.get(b.key)!)
    .find(otherWord);
  if (due) return due;
  const waiting = new Set(run.back.map((b) => b.key));
  for (const ok of [(it: T) => !waiting.has(it.key) && otherWord(it), otherWord, notLast]) {
    const pool = items.filter(ok);
    if (pool.length) return draw(pool, records, rng);
  }
  return draw(items, records, rng);
}

// After an answer: the run moves on; an item answered wrong comes back after 3 to 6 other items (again after
// every wrong answer), one answered right leaves the waiting list.
export function noteAnswer(run: DrillRun, item: DrillItem, correct: boolean, rng: Rng): void {
  run.pos += 1;
  run.last = { key: item.key, id: item.id };
  run.back = run.back.filter((b) => b.key !== item.key);
  if (!correct) run.back.push({ key: item.key, at: run.pos + randInt(rng, ...BACK_GAP) });
}

/* ---------------- what an answer does (DESIGN 12.3) ---------------- */

// Updates the record of an item in `drills` (the stored part: topic id -> key -> record) and returns it.
export function record(drills: Drills, topicId: string, key: string, correct: boolean, day: string): DrillRecord {
  const recs = drills[topicId] || (drills[topicId] = {});
  const r = recs[key] || { answers: 0, wrongAnswers: 0, lastDay: day, lastWrong: 0 };
  recs[key] = {
    answers: r.answers + 1,
    wrongAnswers: r.wrongAnswers + (correct ? 0 : 1),
    lastDay: day,
    lastWrong: correct ? 0 : 1,
  };
  return recs[key];
}
