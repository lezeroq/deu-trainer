// The exercise of a run and its building (app.js's buildExercise, prepSlot and buildFormGap). An exercise is a union
// on `screen` over a common base, with app.js's field names; the run changes it in place as the learner answers.
// The rng is drawn exactly where and in the order app.js draws Math.random (Decision 8 of the phase-4 plan), so the
// run diff can compare exercises built from the same draws.
import type { DrillItem } from "../domain/drills.ts";
import * as X from "../domain/exercises.ts";
import type { ExerciseId, SentencePart, Verdict } from "../domain/exercises.ts";
import * as F from "../domain/forms.ts";
import type { Article, Conj, Slot, Word, WordState } from "../domain/types.ts";
import type { Sentence } from "./catalog.ts";
import type { NoteCode } from "./codes.ts";
import type { Ctx } from "./context.ts";
import type { Rng } from "./ports.ts";

// An option of the choice (level 1) or of the forms choice (fc).
export interface Option {
  text: string;
  ok: boolean;
}
// Level 2: the blanks with what was filled in; `sel` the blank the next letter goes into.
export type Vowels = ReturnType<typeof X.blankVowels> & { filled: (string | null)[]; sel: number | null };
// Levels 3 and 4: `used` holds the tile placed in each slot.
export type Tiles = ReturnType<typeof X.buildTiles> & { used: (number | null)[] };
// A sentence card's level 2 (DESIGN 15.2): its words as tiles, the tile placed in each slot, and the sentence's final
// punctuation shown after the slots.
export interface Order {
  tiles: string[];
  used: (number | null)[];
  end: string;
}
// A sitting of a forms word (DESIGN 11.2): its slots in the order asked, the one asked now, the answers so far,
// and whether the right form of a wrong answer is shown.
export interface Sitting {
  slots: Slot[];
  i: number;
  results: { slot: Slot; ok: boolean; given: string | null }[];
  shown: boolean;
}

// What every exercise has: `level` the exercise asked for, `step` the word's step when it was built, `forms` a verb
// with forms, `askArticle` the article is asked too, `article` the one picked, `retried` the one free retry used,
// `note` the note under the exercise.
export interface ExerciseBase {
  id: string;
  level: ExerciseId;
  word: Word;
  step: number;
  forms: boolean;
  askArticle: boolean;
  article: Article | null;
  retried: boolean;
  note: NoteCode | null;
}

// The sentence of a gap exercise (levels 5 and the verb's step 8) as views carry a sentence (Decision 12): its text,
// index and translation (read when the exercise is built), and its parts with the gaps marked.
export type GapSentence = Sentence & { parts: SentencePart[] };

export type Exercise = ExerciseBase &
  (
    | { screen: "0" }
    | { screen: "1"; options: Option[]; picked: number | null }
    | { screen: "2"; vowels: Vowels }
    | { screen: "3" | "4"; tiles: Tiles }
    | { screen: "5"; sentence: GapSentence; target: string; typed: string | null }
    | { screen: "5a"; target: string; typed: string | null }
    | { screen: "fc"; sit: Sitting; slot: Slot; target: string; options: Option[]; picked: number | null }
    | { screen: "ft"; sit: Sitting; slot: Slot; target: string; typed: string | null; verdict: Verdict | null }
    | {
        screen: "fs";
        sentence: GapSentence | null;
        tense: F.Tense | null; // a past card's sentence: Präteritum or Perfekt (DESIGN 16.2); null for a verb's
        slot: Slot;
        targets: string[];
        target: string;
        typedGaps: string[] | null;
        infOpen: boolean; // the bulb's second stage, the infinitive, is shown (DESIGN 11.2); the translation is a hint
      }
    | { screen: "art"; art: ReturnType<typeof X.buildArticleExercise> }
    // a sentence card (DESIGN 15.2): its translation chosen, its words put in order, its blanks (word indexes of
    // sentenceWords, what was typed once answered), the sentence typed with the first letters given or from memory
    | { screen: "sc"; options: Option[]; picked: number | null }
    | { screen: "so"; order: Order }
    | { screen: "sg"; blanks: number[]; typedBlanks: string[] | null }
    | { screen: "sh"; hint: string; typed: string | null }
    | { screen: "sw"; typed: string | null }
  );

// A sitting's exercise: the forms choice or the forms typing.
export type SittingExercise = Extract<Exercise, { screen: "fc" | "ft" }>;

// The forms of a forms word: only a forms word is asked fc, ft or fs (app.js reads `word.conj` as it is); a past
// card's are its Präteritum (DESIGN 16.2).
const conjOf = (word: Word): Conj => (F.isPast(word) ? word.pret! : word.conj!);
// A past card's level and the tense it asks (DESIGN 16.2): pc and pt the Präteritum, pp and pf the Perfekt.
export const PAST_LEVELS: Partial<Record<ExerciseId, F.Tense>> = { pc: "pret", pt: "pret", pp: "perf", pf: "perf" };

// Builds the exercise `level` of word `id`. `item`: the item of a drill (drills.ts), which says what to ask (forms:
// one slot).
export function buildExercise(c: Ctx, id: string, level: ExerciseId, item: DrillItem | null = null): Exercise {
  const word = c.catalog.mustWord(id);
  const e = c.S.learn.progress[id];
  const base: ExerciseBase = {
    id,
    level,
    word,
    step: e ? e.s : 0,
    forms: F.isFormsWord(word) || F.isPast(word),
    askArticle: false,
    article: null,
    retried: false,
    note: null,
  };
  const ex = buildScreen(c, base, e, item);
  ex.askArticle = level !== "2" && X.asksArticle(word, ex.screen); // level 2 never asks it, even drawn as tiles
  return ex;
}

// An exercise id that no case handles: the type check fails there, and should one come in anyway, it throws.
export function unreachable(x: never): never {
  throw new Error(`unknown exercise ${JSON.stringify(x)}`);
}

// The exercise of `base.level` on its screen, its random draws taken here in this order.
function buildScreen(c: Ctx, base: ExerciseBase, e: WordState | undefined, item: DrillItem | null): Exercise {
  const rng = c.deps.rng;
  const { id, level, word } = base;
  switch (level) {
    case "0":
      return { ...base, screen: "0" };
    case "fc":
    case "ft": {
      // a sitting: every irregular person once, in random order (DESIGN 11.2)
      const sit: Sitting = {
        slots: item?.slot ? [item.slot] : X.shuffle(word.irr, rng),
        i: 0,
        results: [],
        shown: false,
      };
      const slot = sit.slots[0]!;
      const target = conjOf(word)[slot]!;
      const s: SittingExercise =
        level === "fc"
          ? { ...base, screen: "fc", sit, slot, target, options: [], picked: null }
          : { ...base, screen: "ft", sit, slot, target, typed: null, verdict: null };
      prepSlot(s, rng);
      return s;
    }
    case "fs":
      return buildFormGap(c, base, e);
    case "pc":
    case "pp": {
      // a past card's choice (DESIGN 16.2): the form of er and one wrong option, drawn as level 1
      const ch = F.pastChoice(word, PAST_LEVELS[level]!, rng);
      return {
        ...base,
        screen: "1",
        options: ch.options.map((text, i) => ({ text, ok: i === ch.right })),
        picked: null,
      };
    }
    case "pt":
    case "pf":
      // a past card's form of er typed, drawn as level 5a
      return { ...base, screen: "5a", target: F.pastRight(word, PAST_LEVELS[level]!), typed: null };
    case "1": {
      // a sentence card is no word's distractor
      const words = c.catalog.words.filter((w) => !X.isSentence(w));
      const d = X.distractor(words, words.indexOf(word), rng);
      const options = X.shuffle(
        [{ text: X.withArticle(word), ok: true }].concat(d ? [{ text: X.withArticle(d), ok: false }] : []),
        rng,
      );
      return { ...base, screen: "1", options, picked: null };
    }
    case "2": {
      const bv = X.blankVowels(word.w, rng);
      if (bv.blanks.length)
        return { ...base, screen: "2", vowels: { ...bv, filled: bv.blanks.map(() => null), sel: 0 } };
      // a word without letters ("100", "24/7") has nothing to blank: it is asked with level 3's tiles (DESIGN 21)
      const tl = X.buildTiles(word.w, rng, false);
      return { ...base, screen: "3", tiles: { ...tl, used: tl.slots.map(() => null) } };
    }
    case "3":
    case "4": {
      const tl = X.buildTiles(word.w, rng, level === "4");
      return { ...base, screen: level, tiles: { ...tl, used: tl.slots.map(() => null) } };
    }
    case "5": {
      const list = c.catalog.examples[id] || [];
      const i = X.pickGapSentence(list, c.state.lastSentence.get(id), rng);
      if (i < 0) return { ...base, screen: "5a", target: word.w, typed: null };
      c.state.lastSentence.set(id, i);
      const parts = X.parseSentence(list[i]!);
      const sentence = { text: list[i]!, idx: i, ru: c.catalog.translation(id, i), parts };
      return { ...base, screen: "5", sentence, target: parts.find((p) => p.mark)!.mark!, typed: null };
    }
    case "5a":
      return { ...base, screen: "5a", target: word.w, typed: null };
    case X.ART:
      return { ...base, screen: "art", art: X.buildArticleExercise(word) }; // DESIGN 13
    case "sc":
      return buildSentenceChoice(c, base);
    case "so": {
      const { tiles } = X.buildOrder(word.w, rng);
      return { ...base, screen: "so", order: { tiles, used: tiles.map(() => null), end: X.sentenceEnd(word.w) } };
    }
    case "sg": {
      const blanks = X.pickBlanks(word.w, rng, c.state.lastBlanks.get(id));
      c.state.lastBlanks.set(id, blanks);
      return { ...base, screen: "sg", blanks, typedBlanks: null };
    }
    case "sh":
      return { ...base, screen: "sh", hint: X.hintOf(word.w), typed: null };
    case "sw":
      return { ...base, screen: "sw", typed: null };
    default:
      return unreachable(level);
  }
}

// Level 1 of a sentence card (DESIGN 15.2): its translation and two of the other sentence cards of the enabled sets.
// When they give fewer than two different translations, the other enabled words fill up, so there are always three
// different options (two when only one other translation exists at all).
function buildSentenceChoice(c: Ctx, base: ExerciseBase): Exercise {
  const others = c.catalog.enabledWords.filter((w) => w.id !== base.id);
  const ch = X.buildSentenceChoice(base.word, others.filter(X.isSentence), c.deps.rng, others);
  const options = ch.options.map((text, i) => ({ text, ok: i === ch.right }));
  return { ...base, screen: "sc", options, picked: null };
}

// The current question of a sitting: its slot, the right form and, for the forms choice, the options.
export function prepSlot(ex: SittingExercise, rng: Rng): void {
  const sit = ex.sit;
  ex.slot = sit.slots[sit.i]!;
  ex.target = conjOf(ex.word)[ex.slot]!;
  ex.note = null;
  if (ex.screen === "fc") {
    ex.picked = null;
    const options = F.isPast(ex.word)
      ? F.pastFormOptions(ex.word, rng)
      : F.formOptions(ex.word as Word & { conj: Conj }, rng);
    ex.options = options.map((text) => ({
      text,
      ok: X.same(text, ex.target),
    }));
  } else {
    ex.typed = null;
    ex.verdict = null;
  }
}

// Step 8: an example with the form missing (two gaps for a separable verb), rotating over slots and sentences; a
// word without such a sentence gets one typed form instead. A past card's sentences rotate between its Präteritum
// and its Perfekt (DESIGN 16.2: two gaps for a Perfekt); without one it gets a typed Präteritum form.
function buildFormGap(c: Ctx, base: ExerciseBase, e: WordState | undefined): Exercise {
  const { id, word } = base;
  const conj = conjOf(word);
  const list = c.catalog.examples[id] || [];
  const opts = {
    right: e ? e.n - e.w : 0,
    mistakes: e ? e.f : 0,
    seed: F.hashSeed(id),
    avoid: c.state.lastSentence.get(id) ?? -1,
  };
  let pick: { idx: number; slot: Slot; tense: F.Tense | null } | null;
  if (F.isPast(word)) pick = F.pickPastSentence(list, word, opts);
  else {
    const p = F.pickFormSentence(list, conj, opts);
    pick = p && { ...p, tense: null };
  }
  const gaps = { typedGaps: null, infOpen: false };
  const tense = F.isPast(word) ? ("pret" as const) : null;
  if (!pick) {
    const slots = F.conjSlots(conj);
    const slot = slots[Math.floor(c.deps.rng() * slots.length)]!;
    const targets = [conj[slot]!];
    return { ...base, screen: "fs", slot, tense, targets, target: targets[0]!, sentence: null, ...gaps };
  }
  c.state.lastSentence.set(id, pick.idx);
  const parts = X.parseSentence(list[pick.idx]!);
  const targets = parts.filter((p) => p.mark !== undefined).map((p) => p.mark);
  return {
    ...base,
    screen: "fs",
    sentence: { text: list[pick.idx]!, idx: pick.idx, ru: c.catalog.translation(id, pick.idx), parts },
    slot: pick.slot,
    tense: pick.tense,
    targets,
    target: targets.join(" … "),
    ...gaps,
  };
}
