// The run: learning (learn), RANDOM, a drill and a one-off exercise (try), with app.js's startRun, startOne,
// advance, finish, the sittings of a forms word and the input commands. ui shows the exercise and the feedback
// sheet from the view; `seq` grows with every exercise built, so ui knows when a new one is on the screen.
import * as D from "../domain/drills.ts";
import type { DrillItem, DrillRun, Topic } from "../domain/drills.ts";
import * as E from "../domain/engine.ts";
import type { Outcome } from "../domain/engine.ts";
import * as X from "../domain/exercises.ts";
import type { ExerciseId } from "../domain/exercises.ts";
import * as ST from "../domain/stats.ts";
import * as F from "../domain/forms.ts";
import type { Article, DayStats, Slot } from "../domain/types.ts";
import { hintKey } from "./catalog.ts";
import type { Sentence } from "./catalog.ts";
import type { Ctx, Tab } from "./context.ts";
import { buildExercise, PAST_LEVELS, prepSlot } from "./exercise.ts";
import type { Exercise, SittingExercise } from "./exercise.ts";
import { badgeOf, sheetOf } from "./feedback.ts";
import type { Badge, Sheet } from "./feedback.ts";
import { doneOf, homeOffers } from "./home.ts";
import type { DoneView } from "./home.ts";
import * as M from "./marks.ts";
import type { Readable } from "./observable.ts";

export type Mode = "learn" | "random" | "drill" | "try";

export const DRILL_PAUSE = 700; // a drill moves on by itself this long after a right answer (DESIGN 12.5)

// An answer: right or wrong, what the engine said (`res`), what was given, "don't know" (`unknown`), another form
// of the verb (`wrongForm`); `quiet` a drill's right answer (no sheet), `sitting` the end of a sitting; `typos` a
// sentence card's right answer with typos: the words of the sentence typed with one (DESIGN 15.3).
export interface Feedback {
  correct: boolean;
  res: Partial<Outcome & { passed: boolean; relearn: boolean }>;
  given: string | null;
  unknown: boolean;
  wrongForm: boolean;
  quiet?: boolean;
  sitting?: boolean;
  typos?: number[];
  forgiven?: boolean; // a right word with a wrong article, counted right (DESIGN 20)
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

// What ui shows of the run: the exercise, the sheet, the badge, whether "I know this" is offered, whether the sheet
// offers "Put off for an hour" (DESIGN 17), the level-0 card's sentence (a past card's: a Präteritum one, and a
// Perfekt one in `cardPerf`), the day's numbers over the run (runTop), the open translations, and the done screen when
// nothing is left.
export interface RunView {
  mode: Mode;
  seq: number;
  done: boolean;
  ex: Exercise | null;
  fb: Feedback | null;
  sheet: Sheet | null;
  badge: Badge | null;
  canKnow: boolean;
  canSnooze: boolean;
  card: Sentence | null;
  cardPerf: Sentence | null;
  day: DayStats;
  hints: ReadonlySet<string>;
  relearned: number;
  doneView: DoneView | null;
}

export interface Run {
  state: Readable<RunView | null>;
  start(mode: "learn" | "random"): void; // A.start: the home screen's and the done screen's buttons
  startDrill(topicId: string): void; // drill: a topic's button on the Drills screen
  setOn(setId: string): Promise<void>; // set-on: the done screen switches the set it offers on and learns
  openSets(): void; // open-sets: the done screen's Sets button ends the run
  close(): void; // close-run
  next(): void; // A.next: the sheet's "next"
  cardNext(): void; // card-next: the level-0 card's "next"
  dontKnow(): void; // dont-know
  knowNow(): void; // know-now: "I know this"
  undoKnown(): void; // undo-known: the toast's button
  snooze(): void; // snooze: the sheet's "Put off for an hour" (DESIGN 17)
  undoSnooze(): void; // undo-snooze: the toast's button
  sitNext(): void; // sit-next: on from a sitting's slot answered wrong
  hint(key: string): void; // a sentence's translation opens or closes ("<id>:<index>")
  gapHint(): void; // the bulb of level 5's sentence: its translation and the switch `tr` together (DESIGN 18)
  choose(i: number): void; // choose: an option of the choice (level 1, a sentence card's level 1)
  fchoose(i: number): void; // fchoose: an option of the forms choice
  // level 2 (fillVowel, vblank, clearVowel, checkVowels): a letter key, a blank tapped, Backspace, "check"
  vowel(ch: string): void;
  vblank(i: number): void;
  clearVowel(): void;
  checkVowels(): void;
  // levels 3 and 4: a tile, a filled slot tapped, "check" (tile, slot, check-tiles)
  tile(id: number): void;
  slot(i: number): void;
  checkTiles(): void;
  article(a: Article): void; // article: the article picked with the letters or the typed word
  artAnswer(a: Article): void; // art-answer: the article exercise's tap is the answer
  // The typed word and the gap (submitTyped), a sitting's typed form (submitSlot): the text the field keeps while
  // the exercise stays open (what was typed after a note, "" for a retry), null otherwise.
  submitTyped(text: string): string | null;
  submitSlot(text: string): string | null;
  // A verb's gaps (submitGaps): `values` one per gap, `from` the gap with the focus (-1: none). Where the focus goes
  // and whether the values stay (not after a retry); null when answered or nothing happened.
  submitGaps(values: readonly string[], from: number): { keep: boolean; focus: number } | null;
  formsHint(): void; // hint-forms: the next stage of the verb's bulb (openFormsHint), and the switch `tr` (DESIGN 18)
  // A sentence card (DESIGN 15.2). Level 2: a tile into the first empty slot, a filled slot tapped gives its tile
  // back, "check" once every tile is placed.
  orderTile(i: number): void;
  orderSlot(i: number): void;
  checkOrder(): void;
  // Level 3: the typed blanks, `from` the blank with the focus (-1: none); as submitGaps.
  submitBlanks(values: readonly string[], from: number): { keep: boolean; focus: number } | null;
  // Levels 4 and 5: the typed sentence; the text the field keeps while the exercise stays open (a note), else null.
  submitSentence(text: string): string | null;
}

// The run with app.js's startOne, which no button of ui calls: the word card's debug button tries a noun's article
// exercise through it (da1.tryArt, mode "try"), and the tests open one exercise of a word in any mode. app.run is a
// Run; the debug helpers get this.
export interface RunInternal extends Run {
  startOne(id: string, level: ExerciseId, mode?: "try" | "learn" | "random"): void; // one exercise of one word
}

const isSitting = (ex: Exercise): ex is SittingExercise => "sit" in ex;
// An index of a button that is there: one of `n`.
const has = (i: number, n: number): boolean => Number.isInteger(i) && i >= 0 && i < n;
type Of<S extends Exercise["screen"]> = Extract<Exercise, { screen: S }>;

// `go` routes to a tab (the shell's go).
export function createRun(c: Ctx, go: (tab: Tab) => void): RunInternal {
  const { state, S, hub, deps } = c;
  let seq = 0; // exercises built
  let drillTimer = (): void => {}; // cancels the pause after a drill's right answer

  // The sentence a word is put into (level 5, step 7), if the exercise has one.
  const gapSentence = (ex: Exercise): Sentence | null => (ex.screen === "5" || ex.screen === "fs" ? ex.sentence : null);
  // A new exercise. One that puts a word into a sentence (level 5, step 7) opens with the sentence's translation
  // while the switch `tr` is on (DESIGN 18); the open translations were closed before (advance, startOne).
  const build = (id: string, level: ExerciseId, item: DrillItem | null = null): Exercise => {
    seq++;
    const ex = buildExercise(c, id, level, item);
    const s = gapSentence(ex);
    if (S.settings.tr && s?.ru) state.hints.add(hintKey(ex.id, s.idx));
    return ex;
  };
  // The switch `tr` (DESIGN 18), stored with the settings at once.
  const setTr = (on: boolean): void => {
    S.settings.tr = on;
    c.save("settings");
  };
  // the article exercise has no "I know this", nor has a drill (badge)
  const canKnow = (r: RunState): boolean => !!r.ex && !r.fb && r.mode !== "drill" && r.ex.screen !== "art";
  // the sheet after a wrong answer in learn, the card with SNOOZE_AFTER or more wrong of its last answers (DESIGN 17)
  const canSnooze = (r: RunState): boolean =>
    r.mode === "learn" && !!r.ex && !!r.fb && !r.fb.correct && E.mayPutOff(S.learn.progress[r.ex.id]);
  // A judged answer of the learning run into the card's stored last answers `wr` (DESIGN 17), saved with the answer.
  // The level-0 card is no question and leaves them; RANDOM, a drill and a one-off exercise never get here.
  const tally = (r: RunState, ex: Exercise, correct: boolean): void => {
    const e = S.learn.progress[ex.id];
    if (r.mode === "learn" && ex.level !== "0" && e) E.noteAnswer(e, !correct);
  };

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
      canSnooze: canSnooze(r),
      card: r.ex?.screen === "0" ? cardSentence(r.ex.id) : null,
      cardPerf: r.ex?.screen === "0" ? cardSentence(r.ex.id, "perf") : null,
      day: { ...(S.days[c.today()] || ST.emptyDay()) },
      hints: new Set(state.hints),
      relearned: r.relearned,
      doneView: r.done ? doneOf(c, r) : null,
    };
  });

  // The sentence of the level-0 card (viewExercise): the first marked one, else the first one. A past card shows one
  // of each tense (DESIGN 16.2): its first Präteritum sentence, its first Perfekt one with `tense` "perf".
  function cardSentence(id: string, tense: F.Tense = "pret"): Sentence | null {
    const list = c.catalog.examples[id];
    const word = c.catalog.word(id);
    let idx: number;
    if (F.isPast(word)) idx = F.pastCardSentences(list, word)[tense];
    else {
      const text = tense === "pret" ? X.cardSentence(list) : null;
      idx = text ? list!.indexOf(text) : -1;
    }
    return idx < 0 ? null : { text: list![idx]!, idx, ru: c.catalog.translation(id, idx) };
  }
  // what is spoken of a word: with its article, a past card's two forms (DESIGN 16.4)
  const spoken = (ex: Exercise): string => F.headOf(ex.word, ", ");

  function autoPlay(): void {
    const ex = state.run?.ex;
    if (S.settings.autoplay && ex && ex.screen === "0") deps.speech.speak(spoken(ex));
  }

  // A run starts: the undo on offer goes (DESIGN 21), as with every run (startDrill, startOne).
  function startRun(mode: Mode): void {
    M.dropUndo(c);
    state.run = { mode, ex: null, fb: null, done: false, relearned: 0 };
    advance();
  }

  // The next exercise of the run; learn is saved before it shows (the engine introduces and wakes words). Returns
  // the words introduced.
  function advance(): string[] {
    const r = state.run!;
    r.fb = null;
    state.hints = new Set();
    if (r.mode === "drill") {
      drillAdvance(r);
      return [];
    }
    const ctx = c.engineCtx();
    const pick = r.mode === "random" ? E.randomNext(S.learn, ctx) : E.next(S.learn, ctx);
    c.save("learn");
    const introduced = "introduced" in pick ? pick.introduced : [];
    if (pick.done) {
      r.ex = null;
      r.done = true;
      return introduced;
    }
    r.done = false;
    r.ex = build(pick.id, pick.ex);
    return introduced;
  }

  // Records the answer of the current exercise and opens the feedback sheet (level 0 in learn: goes straight on).
  function finish(
    correct: boolean,
    extra: { given?: string | null; unknown?: boolean; wrongForm?: boolean; typos?: number[]; forgiven?: boolean } = {},
  ): void {
    const r = state.run!,
      ex = r.ex;
    if (!ex || r.fb) return;
    if (r.mode === "drill") return drillAnswer(correct, extra);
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
      tally(r, ex, correct);
      res = out;
    }
    if (r.mode !== "try") c.save("learn", "days");
    if (ex.level === "0" && r.mode === "learn") {
      advance();
      autoPlay();
      return;
    }
    r.fb = { correct, res, given: extra.given ?? null, unknown: !!extra.unknown, wrongForm: !!extra.wrongForm };
    if (correct && extra.typos?.length) r.fb.typos = extra.typos;
    if (correct && extra.forgiven) r.fb.forgiven = true;
    if (S.settings.autoplay) deps.speech.speak(spoken(ex));
  }

  // One answered question of a sitting: it counts as an exercise at once. Right: the next slot; wrong: the right
  // form is shown until "next"; the third mistake of the step ends the sitting (one step back).
  function sitAnswer(correct: boolean, given: string | null = null): void {
    const r = state.run!,
      ex = r.ex;
    if (!ex || !isSitting(ex) || r.fb || ex.sit.shown) return;
    if (r.mode === "drill")
      return drillAnswer(correct, {
        given,
        unknown: given === null,
        wrongForm: ex.screen === "ft" && ex.verdict === "form",
      });
    if (state.undo) {
      state.undo = null;
      c.hideToast();
    }
    const res = E.answerSlot(S.learn, ex.id, correct, c.engineCtx());
    ST.countAnswer(S.days, c.today(), correct, res);
    tally(r, ex, correct);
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

  /* ---------------- drills (DESIGN 12) ---------------- */

  // A topic of the Drills screen with enough items of the enabled words (startDrill).
  function startDrill(topicId: string): void {
    const topic = D.topicById(topicId);
    const items = topic ? topic.items(c.catalog.enabledWords, S.learn.progress) : [];
    if (items.length < D.DRILL_MIN) return;
    M.dropUndo(c);
    state.run = {
      mode: "drill",
      ex: null,
      fb: null,
      done: false,
      relearned: 0,
      drill: { topic: topic!, items, run: D.newRun() },
    };
    advance();
  }

  // The next item (12.2), shown by the exercise its topic names, built as in learning; none left ends the run.
  function drillAdvance(r: RunState): void {
    drillTimer();
    const d = r.drill!;
    d.item = D.nextItem(d.items, S.drills[d.topic.id] || {}, d.run, deps.rng);
    r.ex = d.item ? build(d.item.id, d.topic.exercise(d.item), d.item) : null;
    if (!r.ex) state.run = null;
  }

  // An answer in a drill (12.3): the item's record and the day's statistics as in RANDOM; the learning state stays
  // as it is, and so does the undo. Right: confirmed in place (no sheet), the next exercise after DRILL_PAUSE or on
  // a tap; wrong: the feedback sheet, which waits for "next".
  function drillAnswer(
    correct: boolean,
    extra: { given?: string | null; unknown?: boolean; wrongForm?: boolean },
  ): void {
    const r = state.run!,
      ex = r.ex!,
      d = r.drill!,
      item = d.item!;
    D.record(S.drills, d.topic.id, item.key, correct, c.today());
    D.noteAnswer(d.run, item, correct, deps.rng);
    ST.countAnswer(S.days, c.today(), correct, {});
    c.save("drills", "days");
    r.fb = {
      correct,
      res: {},
      quiet: correct,
      given: extra.given ?? null,
      unknown: !!extra.unknown,
      wrongForm: !!extra.wrongForm,
    };
    if (S.settings.autoplay) deps.speech.speak(isSitting(ex) ? ex.target : spoken(ex));
    if (correct)
      drillTimer = deps.timers.after(DRILL_PAUSE, () => {
        if (state.run === r && r.fb?.quiet) next();
      });
  }

  // The exercise on the screen when it is one of `screens` and not answered yet (its inputs lock with the sheet),
  // and not under the peek's backdrop.
  function asked<S extends Exercise["screen"]>(...screens: S[]): Of<S> | null {
    const r = state.run,
      ex = r?.ex;
    return ex && !r.fb && !state.peek && (screens as string[]).includes(ex.screen) ? (ex as Of<S>) : null;
  }

  // One more try after "another word fits here": the note and, where there is one, the sentence's translation.
  function otherWordRetry(ex: Of<"5" | "fs">): void {
    ex.retried = true;
    const s = ex.sentence;
    const hint = s && c.catalog.translation(ex.id, s.idx);
    if (hint) state.hints.add(hintKey(ex.id, s.idx));
    // a verb's sentence: the bulb starts again, with the translation the note points to open; the switch `tr` stays
    // as it is (the learner did not open it)
    if (ex.screen === "fs") ex.infOpen = false;
    ex.note = hint ? "ex.otherWord" : "ex.otherWordNoHint";
  }

  // The typed word (5a) or the word in the gap (5): the article first, then not empty; a form or a synonym, and
  // on level 5 another word of the sets that fits, get one more try. A past card's levels 3 and 4 (pt, pf: drawn
  // as 5a) go to submitPast.
  function submitTyped(ex: Of<"5" | "5a">, typed: string): string | null {
    if (PAST_LEVELS[ex.level]) return submitPast(ex, typed);
    // An article typed in front of the word is the answer's article (DESIGN 21): it is the pick, so the answer is
    // checked without a tap, and the word is judged without it.
    let text = typed;
    if (ex.askArticle) {
      const split = X.splitArticle(typed, ex.target);
      if (split.article) ex.article = split.article;
      if (split.article && ex.note === "ex.pickArticle") ex.note = null;
      text = split.rest;
    }
    if (ex.askArticle && !ex.article) {
      ex.note = "ex.pickArticle";
      return typed;
    }
    const { catalog } = c;
    const v = X.judge(text, {
      target: ex.target,
      word: ex.word,
      forms: catalog.formsOf(ex.word),
      others: catalog.synonymsOf(ex.word),
    });
    if (v === "empty") {
      ex.note = "ex.empty";
      return typed;
    }
    if ((v === "form" || v === "synonym") && !ex.retried) {
      ex.retried = true;
      ex.note = v === "form" ? "ex.form" : "ex.synonym";
      return "";
    }
    if (v === "wrong" && ex.screen === "5" && !ex.retried && F.otherWords(catalog.lookup, typed, ex.id).length) {
      otherWordRetry(ex);
      return "";
    }
    ex.typed = typed;
    finishWithArticle(ex, v === "ok", text.trim());
    return null;
  }

  // An answer of the word's levels 3 and 4 (checkTiles) and 5 and 5a (submitTyped, level 5 asks no article): the
  // word, and the article where one is asked. A wrong article makes it wrong, unless the word is right and the
  // learner forgives a wrong article (DESIGN 20): then it is right, with a note on the sheet. The drills never
  // forgive (20.1). `word` is the word as answered; the given answer is the article picked and that word.
  function finishWithArticle(ex: Exercise, wordOk: boolean, word: string): void {
    const articleOk = !ex.askArticle || X.articleRight(ex.word, ex.article);
    const forgiven = wordOk && !articleOk && !!S.settings.forgiveArticle && state.run?.mode !== "drill";
    const given = ex.askArticle && ex.article ? `${ex.article} ${word}` : word;
    finish(wordOk && (articleOk || forgiven), { given, forgiven });
  }

  // A past card's form of er typed (DESIGN 16.2, levels 3 and 4): judged as typed answers are (case, ä/ae, ß/ss);
  // the Perfekt wants the helper and the participle, and a wrong helper is wrong. Another form of the card is wrong,
  // with a note, as in the forms typing; empty gets a note.
  function submitPast(ex: Of<"5" | "5a">, typed: string): string | null {
    const v = F.judgeForm(typed, [ex.target], c.catalog.verbForms(ex.word));
    if (v === "empty") {
      ex.note = "ex.empty";
      return typed;
    }
    ex.typed = typed;
    finish(v === "ok", { given: typed.trim(), wrongForm: v === "form" });
    return null;
  }

  // The right spellings of a slot's form: a past card's Präteritum of du after s/ß/z either way (hießest, hießt;
  // DESIGN 16.3), any other form as it is.
  const spellings = (ex: Exercise, slot: Slot, target: string): string[] =>
    F.isPast(ex.word) ? F.pretVariants(ex.word, slot) : [target];

  // A typed form in a sitting (step 7). Another form of the verb is wrong, with a note (DESIGN 11.2).
  function submitSlot(ex: Of<"ft">, typed: string): string | null {
    if (ex.sit.shown) {
      sitNext();
      return null;
    }
    const v = F.isPast(ex.word)
      ? F.judgeForm(typed, spellings(ex, ex.slot, ex.target), c.catalog.verbForms(ex.word))
      : X.judge(typed, { target: ex.target, word: ex.word, forms: c.catalog.verbForms(ex.word) });
    if (v === "empty") {
      ex.note = "ex.empty";
      return typed;
    }
    ex.typed = typed;
    ex.verdict = v;
    ex.note = v === "form" ? "ex.forms.wrongForm" : null;
    sitAnswer(v === "ok", typed.trim());
    return null;
  }

  // Step 8: the gaps of a sentence (two for a separable verb). Enter in a gap moves on to an empty one first.
  function submitGaps(ex: Of<"fs">, values: readonly string[], from: number): { keep: boolean; focus: number } | null {
    const { catalog } = c;
    const empty = values.findIndex((v) => !v.trim());
    if (empty >= 0) {
      if (from >= 0 && empty > from && values.some((v) => v.trim())) return { keep: true, focus: empty };
      ex.note = values.length > 1 ? "ex.forms.fill" : "ex.empty";
      return { keep: true, focus: empty };
    }
    const two = ex.targets.length > 1;
    const verdicts = values.map((v, i) =>
      X.judge(v, {
        target: ex.targets[i]!,
        word: ex.word,
        forms: two ? catalog.verbParts(ex.word) : catalog.verbForms(ex.word),
      }),
    );
    // a past card's Präteritum in either spelling (hießt for hießest), the gaps read together
    const correct =
      verdicts.every((v) => v === "ok") ||
      (ex.tense === "pret" && spellings(ex, ex.slot, ex.target).some((f) => X.same(values.join(" "), f)));
    // The gap may fit another verb: what was typed (the pair together) is no form of this verb but a word of the
    // sets. The first time that is no mistake: a note, the translation, one more try (DESIGN 11.2).
    const ofThisVerb = verdicts.some((v) => v === "ok" || v === "form");
    if (
      !correct &&
      !ofThisVerb &&
      !ex.retried &&
      ex.sentence &&
      F.otherWords(catalog.lookup, values[0], ex.id).length
    ) {
      otherWordRetry(ex);
      return { keep: false, focus: 0 }; // the fields are drawn empty; the focus goes to the first
    }
    ex.typedGaps = [...values];
    const wrongForm = !correct && verdicts.some((v) => v === "form");
    finish(correct, { given: values.map((v) => v.trim()).join(" … "), wrongForm });
    return null;
  }

  // A sentence card's blanks (level 3): each typed word against its word by the check of 15.3. Enter in a blank
  // moves on to an empty one first; an empty one gets a note.
  function submitBlanks(
    ex: Of<"sg">,
    values: readonly string[],
    from: number,
  ): { keep: boolean; focus: number } | null {
    const empty = values.findIndex((v) => !v.trim());
    if (empty >= 0) {
      if (from >= 0 && empty > from && values.some((v) => v.trim())) return { keep: true, focus: empty };
      ex.note = values.length > 1 ? "ex.forms.fill" : "ex.empty";
      return { keep: true, focus: empty };
    }
    const words = X.sentenceWords(ex.word.w);
    const checks = ex.blanks.map((b, k) => X.checkSentence(values[k] ?? "", words[b]!));
    const correct = checks.every((x) => x.ok);
    const typos = ex.blanks.filter((_, k) => checks[k]!.typos.length);
    ex.typedBlanks = [...values];
    // what was given: the sentence with the typed words in its blanks
    const given = X.sentenceParts(ex.word.w)
      .map((p) => {
        const k = ex.blanks.indexOf(p.i);
        return k < 0 ? p.pre + p.word + p.post : p.pre + values[k]!.trim() + p.post;
      })
      .join(" ");
    finish(correct, { given, typos });
    return null;
  }

  // A sentence card's typed sentence (levels 4 and 5): the check of 15.3; empty gets a note.
  function submitSentence(ex: Of<"sh" | "sw">, typed: string): string | null {
    if (!typed.trim()) {
      ex.note = "ex.empty";
      return typed;
    }
    const { ok, typos } = X.checkSentence(typed, ex.word.w);
    ex.typed = typed;
    finish(ok, { given: typed.trim(), typos });
    return null;
  }

  // A.next: the sheet's "next", a tap during a drill's pause, or the pause's end.
  function next(): void {
    const r = state.run;
    if (!r?.fb) return; // "next" is on the sheet, or a drill's right answer
    if (r.mode === "try") return close(); // a one-off run ends after its one exercise
    advance();
    autoPlay();
    hub.changed();
  }

  function close(): void {
    if (!state.run) return; // the button is only on a run's screens
    state.run = null;
    c.wake(); // home shows again
    hub.changed();
  }

  return {
    state: view,
    start(mode) {
      // The buttons are on home (no run, the learn tab) and on the done screen, as these screens offer them: home
      // learn while anything is active or new, home RANDOM from RANDOM_MIN learned words (or any when done), the
      // done screen only RANDOM, with any learned word.
      const r = state.run;
      if (r) {
        if (!r.done || mode !== "random" || !doneOf(c, r).random) return;
      } else if (state.tab !== "learn" || !homeOffers(c)[mode]) return;
      startRun(mode);
      autoPlay();
      hub.changed();
    },
    // The done screen's button for the first set that is off: switched on (a built-in set loads first), then the
    // run starts again in learn, without autoPlay (app.js's set-on calls startRun directly). Only while that done
    // screen is still there when the set has loaded (DESIGN 21): the learner may have left it meanwhile.
    async setOn(setId) {
      const r = state.run;
      if (!r?.done || doneOf(c, r).more?.id !== setId) return;
      await c.catalog.switchSet(setId, true);
      if (state.run !== r) return hub.changed();
      startRun("learn");
      hub.changed();
    },
    openSets() {
      if (!state.run?.done) return; // the button is on the done screen
      state.run = null;
      go("sets");
    },
    // One exercise of one word, outside the learning flow. Mode "try" (?debug, the word page) is a one-off run: its
    // answer changes nothing stored, "next" and closing go back.
    startOne(id, level, mode = "try") {
      if (!c.catalog.word(id)) return;
      M.dropUndo(c);
      state.run = { mode, ex: null, fb: null, done: false, relearned: 0 };
      state.hints = new Set();
      state.run.ex = build(id, level);
      hub.changed();
    },
    // The topics' buttons are on the Drills screen (no run), enabled with enough items.
    startDrill(topicId) {
      if (state.run || state.tab !== "drills") return;
      startDrill(topicId);
      hub.changed();
    },
    // While a tapped word's card is open, its backdrop covers the run's screen and app.js's keys stop: no button or
    // key of the run acts (Decision 10). The drill pause's own end (the timer) goes on, as in app.js.
    close() {
      if (!state.peek) close();
    },
    next() {
      if (!state.peek) next();
    },
    cardNext() {
      if (state.peek || state.run?.ex?.screen !== "0") return;
      finish(true);
      hub.changed();
    },
    dontKnow() {
      const ex = state.run?.ex;
      if (state.peek || !ex || ex.screen === "0") return; // the card has no "don't know"
      if (isSitting(ex)) sitAnswer(false);
      else finish(false, { unknown: true });
      hub.changed();
    },
    knowNow() {
      const r = state.run;
      if (state.peek || !r || !canKnow(r)) return;
      M.markLearned(c, r.ex!.id);
      advance();
      autoPlay();
      hub.changed();
    },
    undoKnown() {
      // the toast's button: there while the toast shows
      if (!M.undoOffered(c, "known")) return;
      M.undoKnown(c);
      if (state.run?.done) advance();
      hub.changed();
    },
    // The sheet's second button (DESIGN 17): the card is put off for an hour and the run goes on without it.
    snooze() {
      const r = state.run;
      if (state.peek || !r || !canSnooze(r)) return;
      M.snooze(c, r.ex!.id);
      const added = advance();
      if (state.undo?.kind === "snooze") state.undo.added = added; // taken back by the undo (DESIGN 17)
      autoPlay();
      hub.changed();
    },
    undoSnooze() {
      // the toast's button, as undoKnown's
      if (!M.undoOffered(c, "snooze")) return;
      M.undoSnooze(c);
      if (state.run?.done) advance();
      hub.changed();
    },
    sitNext() {
      const ex = state.run?.ex;
      if (state.peek || !ex || !isSitting(ex) || !ex.sit.shown) return; // "next" shows with the right form of a wrong answer
      sitNext();
      hub.changed();
    },
    // the bulb of the level-0 card, the sheet and the word card: the translation only, never the switch `tr`
    hint(key) {
      if (state.peek) return; // the bulbs are under the peek's backdrop (Decision 10)
      if (state.hints.has(key)) state.hints.delete(key);
      else state.hints.add(key);
      hub.changed();
    },
    // The bulb of a word's gap (level 5, DESIGN 18): its one stage opens or closes the translation, and the switch
    // with it. As every bulb it is a hint, also under the sheet.
    gapHint() {
      const ex = state.run?.ex;
      if (state.peek || ex?.screen !== "5" || !ex.sentence.ru) return;
      const key = hintKey(ex.id, ex.sentence.idx);
      const on = !state.hints.has(key);
      if (on) state.hints.add(key);
      else state.hints.delete(key);
      setTr(on);
      hub.changed();
    },
    choose(i) {
      const r = state.run,
        ex = r?.ex;
      // the options lock with the sheet
      if (state.peek || (ex?.screen !== "1" && ex?.screen !== "sc") || r!.fb || !ex.options[i]) return;
      ex.picked = i;
      const o = ex.options[i];
      finish(o.ok, { given: o.text });
      hub.changed();
    },
    fchoose(i) {
      const r = state.run,
        ex = r?.ex;
      if (state.peek || ex?.screen !== "fc" || r!.fb || ex.sit.shown || !ex.options[i]) return;
      ex.picked = i;
      const o = ex.options[i];
      sitAnswer(o.ok, o.text);
      hub.changed();
    },
    // a letter goes into the selected blank, the selection moves on to the next empty one
    vowel(ch) {
      const v = asked("2")?.vowels;
      if (!v || !v.options.includes(ch)) return; // only the letters of its keys
      const at = v.sel ?? X.nextEmpty(v.filled);
      if (at == null) return;
      v.filled[at] = ch;
      v.sel = X.nextEmpty(v.filled, at);
      hub.changed();
    },
    // a filled blank is cleared and selected (one tap to change one's mind); an empty one is selected
    vblank(i) {
      const v = asked("2")?.vowels;
      if (!v || !has(i, v.blanks.length)) return;
      v.filled[i] = null;
      v.sel = i;
      hub.changed();
    },
    // Backspace: the filled blank before the selection (or the last one) is cleared and selected
    clearVowel() {
      const v = asked("2")?.vowels;
      if (!v) return;
      const before = v.sel ?? v.filled.length;
      for (let i = before - 1; i >= 0; i--)
        if (v.filled[i] != null) {
          v.filled[i] = null;
          v.sel = i;
          return hub.changed();
        }
    },
    // "check": the whole word is judged once; empty blanks are wrong
    checkVowels() {
      const v = asked("2")?.vowels;
      if (!v || !v.filled.some((x) => x != null)) return;
      const { ok } = X.judgeBlanks(v.filled, v.need);
      finish(ok, { given: ok ? null : X.enteredWord(v.chars, v.blanks, v.filled) });
      hub.changed();
    },
    tile(id) {
      const tl = asked("3", "4")?.tiles;
      if (!tl || !tl.tiles.some((t) => t.id === id) || tl.used.includes(id)) return; // a used tile is disabled
      const slot = tl.used.findIndex((x, i) => x === null && tl.slots[i] === null);
      if (slot < 0) return;
      tl.used[slot] = id;
      hub.changed();
    },
    slot(i) {
      const tl = asked("3", "4")?.tiles;
      // a slot of the word's letters with a tile in it (an empty one is disabled, a fixed character no button)
      if (!tl || !has(i, tl.slots.length) || tl.slots[i] !== null || tl.used[i] === null) return;
      tl.used[i] = null;
      hub.changed();
    },
    checkTiles() {
      const ex = asked("3", "4");
      if (!ex) return;
      const tl = ex.tiles;
      if (!tl.used.every((x, i) => x !== null || tl.slots[i] !== null)) return; // "check" waits for every slot
      if (ex.askArticle && !ex.article) {
        c.toast({ code: "ex.pickArticle" });
        return hub.changed();
      }
      const slots = tl.chars.map((ch, i) =>
        tl.slots[i] !== null ? ch : tl.used[i] === null ? null : tl.tiles[tl.used[i]!]!.ch,
      );
      finishWithArticle(ex, X.tilesRight(slots, ex.word.w), X.spelled(slots));
      hub.changed();
    },
    article(a) {
      const ex = asked("3", "4", "5", "5a");
      if (!ex?.askArticle) return; // the articles show only where one is asked
      ex.article = a;
      if (ex.note === "ex.pickArticle") ex.note = null;
      hub.changed();
    },
    // the article exercise (DESIGN 13): the tap is the answer
    artAnswer(a) {
      const ex = asked("art");
      if (!ex) return;
      ex.article = a;
      const j = X.judgeArticle(ex.word, ex.article);
      finish(j.ok, { given: j.given });
      hub.changed();
    },
    submitTyped(text) {
      const ex = asked("5", "5a");
      if (!ex) return null;
      const keep = submitTyped(ex, text);
      hub.changed();
      return keep;
    },
    submitSlot(text) {
      const ex = asked("ft");
      if (!ex) return null;
      const keep = submitSlot(ex, text);
      hub.changed();
      return keep;
    },
    submitGaps(values, from) {
      const ex = asked("fs");
      if (!ex) return null;
      const out = submitGaps(ex, values, from);
      hub.changed();
      return out;
    },
    orderTile(i) {
      const o = asked("so")?.order;
      if (!o || !has(i, o.tiles.length) || o.used.includes(i)) return; // a placed tile is used up
      const slot = o.used.indexOf(null);
      if (slot < 0) return;
      o.used[slot] = i;
      hub.changed();
    },
    orderSlot(i) {
      const o = asked("so")?.order;
      if (!o || !has(i, o.used.length) || o.used[i] === null) return; // an empty slot is disabled
      o.used[i] = null;
      hub.changed();
    },
    checkOrder() {
      const ex = asked("so");
      if (!ex || ex.order.used.includes(null)) return; // "check" waits for every tile
      const placed = ex.order.used.map((t) => ex.order.tiles[t!]!);
      finish(X.orderRight(placed, ex.word.w), { given: placed.join(" ") + ex.order.end });
      hub.changed();
    },
    submitBlanks(values, from) {
      const ex = asked("sg");
      if (!ex) return null;
      const out = submitBlanks(ex, values, from);
      hub.changed();
      return out;
    },
    submitSentence(text) {
      const ex = asked("sh", "sw");
      if (!ex) return null;
      const keep = submitSentence(ex, text);
      hub.changed();
      return keep;
    },
    // The next stage of the verb's bulb (DESIGN 11.2, 18): the translation (and the switch `tr` on), then the
    // infinitive; after both, the translation closes (and `tr` off) and opens again (and `tr` on). Without a
    // translation its one stage is the infinitive. The bulb stays on the sentence under the sheet.
    formsHint() {
      const ex = state.run?.ex;
      if (state.peek || ex?.screen !== "fs" || !ex.sentence) return; // the bulb is under the peek's backdrop
      const key = hintKey(ex.id, ex.sentence.idx);
      if (!ex.sentence.ru) ex.infOpen = true;
      else if (!state.hints.has(key)) {
        state.hints.add(key);
        setTr(true);
      } else if (!ex.infOpen) ex.infOpen = true;
      else {
        state.hints.delete(key);
        setTr(false);
      }
      hub.changed();
    },
  };
}
