// What the badge over an exercise and the feedback sheet after an answer show (app.js's badge, feedbackHTML and
// sittingFeedbackHTML), as data: ui draws the word, its table of forms and the sentence from it.
import * as E from "../domain/engine.ts";
import * as X from "../domain/exercises.ts";
import * as F from "../domain/forms.ts";
import type { ExerciseId } from "../domain/exercises.ts";
import type { Slot } from "../domain/types.ts";
import type { Sentence } from "./catalog.ts";
import type { SheetHead, SheetNote } from "./codes.ts";
import type { Ctx } from "./context.ts";
import { PAST_LEVELS, unreachable } from "./exercise.ts";
import type { Exercise, SittingExercise } from "./exercise.ts";
import type { RunState } from "./run.ts";

export type { SheetHead, SheetNote } from "./codes.ts";

// The badge over an exercise: a drill's topic, the article exercise (no level), or the level shown (`n`, the
// "Level n" of the badge) and its name (`name`, the tail of the `level.<name>` key); in RANDOM only the level.
export type Badge =
  { kind: "drill"; topic: string } | { kind: "art" } | { kind: "level"; random: boolean; n: string; name: ExerciseId };

// The feedback sheet: its tone and head; what was given against the right answer (only after a wrong answer with
// something given; in Russian after a sentence card's level 1, else German); a sentence card's right answer with
// typos: the words of the sentence to mark and what was typed (DESIGN 15.3); a table of forms (a verb's slot that
// was asked, `perf` a past card's Perfekt; or a sitting's answers by slot); the sentence shown with the word; the
// notes in order.
export interface Sheet {
  tone: "good" | "bad";
  head: SheetHead;
  compare: { given: string; right: string; lang: "de" | "ru" } | null;
  typos: { words: number[]; given: string } | null;
  table:
    | { kind: "slot"; need: Slot; perf: boolean }
    | { kind: "results"; results: Partial<Record<Slot, { ok: boolean; given: string | null }>> }
    | null;
  sentence: Sentence | null;
  notes: SheetNote[];
}

// app.js's badge: null without an exercise (the done screen).
export function badgeOf(c: Pick<Ctx, "catalog">, run: RunState): Badge | null {
  const ex = run.ex;
  if (!ex) return null;
  // a drill: the topic's name, whatever its exercise (also before the article exercise's own badge)
  if (run.mode === "drill") return { kind: "drill", topic: run.drill!.topic.id };
  // the article exercise has no level and no "I know this" (it asks the article, not the word)
  if (ex.screen === "art") return { kind: "art" };
  const random = run.mode === "random";
  const lv = ex.level === "5" && ex.screen === "5a" ? "5a" : ex.level;
  // a forms word and a sentence card: the level of its step (DESIGN 11.2: 0–5, the forms choice 1a, the forms
  // typing 4a; DESIGN 15.2: 0–5), in RANDOM its review step's
  const track = c.catalog.trackOf(ex.id);
  const n = track !== "word" ? E.levelOf(track, random ? E.reviewOf(track) : ex.step).label : lv;
  return { kind: "level", random, n, name: lv };
}

// app.js's feedbackHTML and sittingFeedbackHTML: null without an answer, and for a drill's right answer (`quiet`,
// confirmed in place).
export function sheetOf(c: Pick<Ctx, "S" | "catalog">, run: RunState): Sheet | null {
  const { ex, fb } = run;
  if (!ex || !fb || fb.quiet) return null;
  const w = ex.word;
  const tone = fb.correct ? "good" : "bad";
  if (fb.sitting) {
    // the end of a sitting: every form with what was answered, and what happens to the word
    const sit = (ex as SittingExercise).sit;
    const notes: SheetNote[] = [];
    if (fb.res.dropped) notes.push({ code: "fb.dropped" });
    else if (fb.res.passed) {
      notes.push({ code: "sit.passed" });
      if (fb.res.entered) notes.push({ code: "fb.formsEntered" });
    } else notes.push({ code: "sit.again" });
    return {
      tone,
      head: fb.correct ? "sit.right" : fb.res.dropped ? "fb.wrong" : "sit.wrong",
      compare: null,
      typos: null,
      table: {
        kind: "results",
        results: Object.fromEntries(sit.results.map((x) => [x.slot, { ok: x.ok, given: x.given }])),
      },
      sentence: null,
      notes,
    };
  }
  // a sentence card's level 1 picks among translations: its translation is the right one; a past card's levels 1–4
  // ask the Präteritum or the Perfekt of er
  const tense = PAST_LEVELS[ex.level];
  const right = rightAnswer(ex);
  const examples = c.catalog.examples[w.id];
  const own = "sentence" in ex && ex.sentence ? ex.sentence : null;
  // the sentence shown: the exercise's own; a past card's levels 1–4 one of the tense asked (DESIGN 16.2); else the
  // card's sentence
  const asked = tense ? F.pastCardSentences(examples, w)[tense] : -1;
  const idx = own ? own.idx : asked >= 0 ? asked : F.cardSentenceIndex(examples, w, null);
  const e = c.S.learn.progress[w.id];
  const card = X.isSentence(w); // a sentence card's notes say "sentence" (DESIGN 15)
  const notes: SheetNote[] = [];
  // a right word with a wrong article, forgiven (DESIGN 20): the whole word with its right article(s)
  if (fb.forgiven) notes.push({ code: "fb.article", word: X.withArticle(w) });
  if (fb.wrongForm) notes.push({ code: "ex.forms.wrongForm" });
  if (fb.res.completed) notes.push({ code: card ? "fb.sentenceCompleted" : "fb.completed", days: e!.iv });
  if (fb.res.entered) notes.push({ code: card ? "fb.sentenceEntered" : ex.forms ? "fb.formsEntered" : "fb.entered" });
  if (fb.res.dropped) notes.push({ code: card ? "fb.sentenceDropped" : "fb.dropped" });
  if (fb.res.relearn) notes.push({ code: card ? "fb.sentenceRelearn" : "fb.relearn" });
  return {
    tone,
    head: fb.correct ? "fb.right" : fb.unknown ? "fb.unknown" : "fb.wrong",
    compare: !fb.correct && fb.given ? { given: fb.given, right, lang: ex.screen === "sc" ? "ru" : "de" } : null,
    typos: fb.correct && fb.typos?.length ? { words: fb.typos, given: fb.given ?? "" } : null,
    table:
      (ex.screen === "fs" || ex.screen === "ft") && !fb.correct
        ? { kind: "slot", need: ex.slot, perf: ex.screen === "fs" && ex.tense === "perf" }
        : null,
    sentence: c.catalog.sentence(w.id, idx),
    notes,
  };
}

// The right answer the sheet compares with what was given: a sentence card's translation on its level 1 (Russian),
// the form asked (a gap, a sitting's form, a past card's level), the noun with its article where the article was
// asked (the article exercise too), else the word.
function rightAnswer(ex: Exercise): string {
  const tense = PAST_LEVELS[ex.level];
  if (tense) return F.pastRight(ex.word, tense);
  switch (ex.screen) {
    case "sc":
      return ex.word.ru;
    case "5":
    case "fs":
    case "ft":
      return ex.target;
    case "art":
      return X.withArticle(ex.word);
    case "0":
    case "1":
    case "2":
    case "3":
    case "4":
    case "5a":
    case "fc":
    case "so":
    case "sg":
    case "sh":
    case "sw":
      return ex.askArticle ? X.withArticle(ex.word) : ex.word.w;
    default:
      return unreachable(ex);
  }
}
