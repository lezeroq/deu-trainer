// The run: learning (learn), RANDOM, a drill and a one-off exercise (try), with app.js's startRun, startOne,
// advance, finish, the sittings of a forms word and the input commands. ui shows the exercise and the feedback
// sheet from the view; `seq` grows with every exercise built, so ui knows when a new one is on the screen.
import type { DrillItem, DrillRun, Topic } from "../domain/drills.ts";
import * as E from "../domain/engine.ts";
import type { Outcome } from "../domain/engine.ts";
import * as X from "../domain/exercises.ts";
import type { ExerciseId } from "../domain/exercises.ts";
import * as ST from "../domain/stats.ts";
import type { DayStats } from "../domain/types.ts";
import type { Sentence } from "./catalog.ts";
import type { Ctx } from "./context.ts";
import { buildExercise, prepSlot } from "./exercise.ts";
import type { Exercise, SittingExercise } from "./exercise.ts";
import { badgeOf, sheetOf } from "./feedback.ts";
import type { Badge, Sheet } from "./feedback.ts";
import * as M from "./marks.ts";
import type { Readable } from "./observable.ts";

export type Mode = "learn" | "random" | "drill" | "try";

// An answer: right or wrong, what the engine said (`res`), what was given, "don't know" (`unknown`), another form
// of the verb (`wrongForm`); `quiet` a drill's right answer (no sheet), `sitting` the end of a sitting.
export interface Feedback {
  correct: boolean;
  res: Partial<Outcome & { passed: boolean; relearn: boolean }>;
  given: string | null;
  unknown: boolean;
  wrongForm: boolean;
  quiet?: boolean;
  sitting?: boolean;
}

// app.js's `ui.run`: `fb` the answer while its sheet is open; `done` nothing active is left; `relearned` the words
// RANDOM sent back to learning in this run.
export interface RunState {
  mode: Mode;
  ex: Exercise | null;
  fb: Feedback | null;
  done: boolean;
  relearned: number;
  drill?: { topic: Topic; items: DrillItem[]; run: DrillRun; item?: DrillItem | null };
}

// What ui shows of the run: the exercise, the sheet, the badge, whether "I know this" is offered, the level-0
// card's sentence, the day's numbers over the run and the open translations.
export interface RunView {
  mode: Mode;
  seq: number;
  done: boolean;
  ex: Exercise | null;
  fb: Feedback | null;
  sheet: Sheet | null;
  badge: Badge | null;
  canKnow: boolean;
  card: Sentence | null;
  day: DayStats;
  hints: ReadonlySet<string>;
  relearned: number;
}

export interface Run {
  state: Readable<RunView | null>;
  start(mode: "learn" | "random"): void; // A.start: the home screen's and the done screen's buttons
  startOne(id: string, level: ExerciseId, mode?: "try" | "learn" | "random"): void; // one exercise of one word
  close(): void; // close-run
  next(): void; // A.next: the sheet's "next"
  cardNext(): void; // card-next: the level-0 card's "next"
  dontKnow(): void; // dont-know
  knowNow(): void; // know-now: "I know this"
  undoKnown(): void; // undo-known: the toast's button
  sitNext(): void; // sit-next: on from a sitting's slot answered wrong
  hint(key: string): void; // a sentence's translation opens or closes ("<id>:<index>")
  choose(i: number): void; // choose: an option of the choice (level 1)
  fchoose(i: number): void; // fchoose: an option of the forms choice
}

const isSitting = (ex: Exercise): ex is SittingExercise => "sit" in ex;

export function createRun(c: Ctx): Run {
  const { state, S, hub, deps } = c;
  let seq = 0; // exercises built

  const build = (id: string, level: ExerciseId): Exercise => {
    seq++;
    return buildExercise(c, id, level);
  };
  // the article exercise has no "I know this", nor has a drill (badge)
  const canKnow = (r: RunState): boolean => !!r.ex && !r.fb && r.mode !== "drill" && r.ex.screen !== "art";

  const view = hub.view((): RunView | null => {
    const r = state.run;
    if (!r) return null;
    return {
      mode: r.mode,
      seq,
      done: r.done,
      ex: r.ex,
      fb: r.fb,
      sheet: sheetOf(c, r),
      badge: badgeOf(c, r),
      canKnow: canKnow(r),
      card: r.ex?.screen === "0" ? cardSentence(r.ex.id) : null,
      day: { ...(S.days[c.today()] || ST.emptyDay()) },
      hints: new Set(state.hints),
      relearned: r.relearned,
    };
  });

  // The sentence of the level-0 card (viewExercise): the first marked one, else the first one.
  function cardSentence(id: string): Sentence | null {
    const list = c.catalog.examples[id];
    const text = X.cardSentence(list);
    if (!text) return null;
    const idx = list!.indexOf(text);
    return { text, idx, ru: c.catalog.translation(id, idx) };
  }

  function autoPlay(): void {
    const ex = state.run?.ex;
    if (S.settings.autoplay && ex && ex.screen === "0") deps.speech.speak(X.withArticle(ex.word));
  }

  function startRun(mode: Mode): void {
    state.run = { mode, ex: null, fb: null, done: false, relearned: 0 };
    advance();
  }

  // The next exercise of the run; learn is saved before it shows (the engine introduces and wakes words).
  function advance(): void {
    const r = state.run!;
    r.fb = null;
    state.hints = new Set();
    const ctx = c.engineCtx();
    const pick = r.mode === "random" ? E.randomNext(S.learn, ctx) : E.next(S.learn, ctx);
    c.save("learn");
    if (pick.done) {
      r.ex = null;
      r.done = true;
      return;
    }
    r.done = false;
    r.ex = build(pick.id, pick.ex);
  }

  // Records the answer of the current exercise and opens the feedback sheet (level 0 in learn: goes straight on).
  function finish(
    correct: boolean,
    extra: { given?: string | null; unknown?: boolean; wrongForm?: boolean } = {},
  ): void {
    const r = state.run!,
      ex = r.ex;
    if (!ex || r.fb) return;
    if (state.undo) {
      state.undo = null; // undo is offered until the next answer
      c.hideToast();
    }
    const ctx = c.engineCtx();
    let res: Feedback["res"];
    if (r.mode === "try") {
      res = {}; // a one-off run: nothing in learn or the day's statistics
    } else if (r.mode === "random") {
      res = E.randomAnswer(S.learn, ex.id, correct, ctx);
      if (res.relearn) r.relearned++;
      ST.countAnswer(S.days, c.today(), correct, {});
    } else {
      const out = E.answer(S.learn, ex.id, ex.level, correct, ctx);
      ST.countAnswer(S.days, c.today(), correct, out);
      res = out;
    }
    if (r.mode !== "try") c.save("learn", "days");
    if (ex.level === "0" && r.mode === "learn") {
      advance();
      autoPlay();
      return;
    }
    r.fb = { correct, res, given: extra.given ?? null, unknown: !!extra.unknown, wrongForm: !!extra.wrongForm };
    if (S.settings.autoplay) deps.speech.speak(X.withArticle(ex.word));
  }

  // One answered question of a sitting: it counts as an exercise at once. Right: the next slot; wrong: the right
  // form is shown until "next"; the third mistake of the step ends the sitting (one step back).
  function sitAnswer(correct: boolean, given: string | null = null): void {
    const r = state.run!,
      ex = r.ex;
    if (!ex || !isSitting(ex) || r.fb || ex.sit.shown) return;
    if (state.undo) {
      state.undo = null;
      c.hideToast();
    }
    const res = E.answerSlot(S.learn, ex.id, correct, c.engineCtx());
    ST.countAnswer(S.days, c.today(), correct, res);
    c.save("learn", "days");
    ex.sit.results.push({ slot: ex.slot, ok: correct, given });
    if (res.dropped) {
      r.fb = { correct: false, res, given: null, unknown: false, wrongForm: false, sitting: true };
      return;
    }
    if (correct) return sitNext();
    ex.sit.shown = true;
  }

  // The next question, or the end of the sitting: all right passes the step, otherwise it is asked again later.
  function sitNext(): void {
    const r = state.run!,
      ex = r.ex;
    if (!ex || !isSitting(ex) || r.fb) return;
    const sit = ex.sit;
    sit.i += 1;
    sit.shown = false;
    if (sit.i < sit.slots.length) return prepSlot(ex, deps.rng);
    const allRight = sit.results.every((x) => x.ok);
    const res = E.endSitting(S.learn, ex.id, allRight, c.engineCtx());
    c.save("learn");
    r.fb = { correct: allRight, res, given: null, unknown: false, wrongForm: false, sitting: true };
    if (S.settings.autoplay) deps.speech.speak(ex.word.w);
  }

  function close(): void {
    if (!state.run) return; // the button is only on a run's screens
    state.run = null;
    c.save("learn", "days");
    hub.changed();
  }

  return {
    state: view,
    start(mode) {
      // the buttons are on home (no run, the learn tab) and on the done screen
      if (state.run ? !state.run.done : state.tab !== "learn") return;
      startRun(mode);
      autoPlay();
      hub.changed();
    },
    // One exercise of one word, outside the learning flow. Mode "try" (?debug, the word page) is a one-off run: its
    // answer changes nothing stored, "next" and closing go back.
    startOne(id, level, mode = "try") {
      if (!c.catalog.word(id)) return;
      state.run = { mode, ex: null, fb: null, done: false, relearned: 0 };
      state.hints = new Set();
      state.run.ex = build(id, level);
      hub.changed();
    },
    close,
    next() {
      const r = state.run;
      if (!r?.fb) return; // "next" is on the sheet, or a drill's right answer
      if (r.mode === "try") return close(); // a one-off run ends after its one exercise
      advance();
      autoPlay();
      hub.changed();
    },
    cardNext() {
      if (state.run?.ex?.screen !== "0") return;
      finish(true);
      hub.changed();
    },
    dontKnow() {
      const ex = state.run?.ex;
      if (!ex || ex.screen === "0") return; // the card has no "don't know"
      if (isSitting(ex)) sitAnswer(false);
      else finish(false, { unknown: true });
      hub.changed();
    },
    knowNow() {
      const r = state.run;
      if (!r || !canKnow(r)) return;
      M.markLearned(c, r.ex!.id);
      advance();
      autoPlay();
      hub.changed();
    },
    undoKnown() {
      if (state.undo?.kind !== "known") return;
      M.undoKnown(c);
      if (state.run?.done) advance();
      hub.changed();
    },
    sitNext() {
      const ex = state.run?.ex;
      if (!ex || !isSitting(ex) || !ex.sit.shown) return; // "next" shows with the right form of a wrong answer
      sitNext();
      hub.changed();
    },
    hint(key) {
      if (state.hints.has(key)) state.hints.delete(key);
      else state.hints.add(key);
      hub.changed();
    },
    choose(i) {
      const r = state.run,
        ex = r?.ex;
      if (ex?.screen !== "1" || r!.fb || !ex.options[i]) return; // the options lock with the sheet
      ex.picked = i;
      const o = ex.options[i];
      finish(o.ok, { given: o.text });
      hub.changed();
    },
    fchoose(i) {
      const r = state.run,
        ex = r?.ex;
      if (ex?.screen !== "fc" || r!.fb || ex.sit.shown || !ex.options[i]) return;
      ex.picked = i;
      const o = ex.options[i];
      sitAnswer(o.ok, o.text);
      hub.changed();
    },
  };
}
