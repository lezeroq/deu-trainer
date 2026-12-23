// The run: learning (learn), RANDOM, a drill and a one-off exercise (try). This module holds what ui sees of it (the
// view, the Run commands) and the commands that start, go on with and end a run, the marks' buttons and the
// sentences' bulbs; the inner steps are flow.ts's, the answering commands answers.ts's, the editing of an answer
// before "check" inputs.ts's. ui shows the exercise and the feedback sheet from the view; `seq` grows with every
// exercise built, so ui knows when a new one is on the screen.
import type { DrillItem, DrillRun, Topic } from "../domain/drills.ts";
import type { Outcome } from "../domain/engine.ts";
import type { ExerciseId } from "../domain/exercises.ts";
import * as F from "../domain/forms.ts";
import * as ST from "../domain/stats.ts";
import type { Skills } from "../domain/skills.ts";
import type { Article, DayStats, WordState } from "../domain/types.ts";
import { createAnswers } from "./answers.ts";
import { hintKey } from "./catalog.ts";
import type { Sentence } from "./catalog.ts";
import type { Ctx, Tab } from "./context.ts";
import type { Exercise } from "./exercise.ts";
import { badgeOf, sheetOf } from "./feedback.ts";
import type { Badge, Sheet } from "./feedback.ts";
import { createFlow, isSitting } from "./flow.ts";
import { doneOf, homeOffers, skillsToday } from "./home.ts";
import type { DoneView } from "./home.ts";
import { checkable, createInputs, marksOf } from "./inputs.ts";
import * as M from "./marks.ts";
import type { Readable } from "./observable.ts";

export type Mode = "learn" | "random" | "drill" | "try";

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

// The run on the screen: `fb` the answer while its sheet is open; `done` nothing active is left (a practice: every
// item answered right); `relearned` the words RANDOM sent back to learning in this run; `seen` the items ("<topic>
// <key>") whose first answer in this run counted in the skills (DESIGN 24); `guess` what the right answer on the sheet
// changed (DESIGN 25). A drill's `practice`: the drill Home
// offers (DESIGN 24), its items asked until each is answered right, `right` those answered right, `wrong` those
// answered wrong at least once.
export interface RunState {
  mode: Mode;
  ex: Exercise | null;
  fb: Feedback | null;
  done: boolean;
  relearned: number;
  seen?: Set<string>;
  guess?: Guess;
  drill?: {
    topic: Topic;
    items: DrillItem[];
    run: DrillRun;
    item?: DrillItem | null;
    practice?: { right: Set<string>; wrong: Set<string> };
  };
}

// The state before a right answer (DESIGN 25): the word's entry (none: a new word), the tick and the word shown last,
// the day's statistics, and with an article picked the skills and the run's items counted.
export interface Guess {
  tick: number;
  last: string | null;
  entry: WordState | undefined;
  day: string;
  counts: DayStats;
  skills?: Skills;
  seen?: Set<string>;
}

// What ui shows of the run: the exercise, the sheet, the badge, whether "I know this" is offered, whether the sheet
// offers "Put off for an hour" (DESIGN 17) or "Guessed" (DESIGN 25), the level-0 card's sentence (a past card's: a Präteritum one, and a
// Perfekt one in `cardPerf`), the day's numbers over the run, the open translations, and the done screen when
// nothing is left. `checkable`: "check" can be pressed (inputs.checkable); `marks`: once answered, the places of
// the answer right or wrong (inputs.marksOf), which ui colours.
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
  canGuess: boolean;
  checkable: boolean;
  marks: (boolean | null)[] | null;
  card: Sentence | null;
  cardPerf: Sentence | null;
  day: DayStats;
  hints: ReadonlySet<string>;
  relearned: number;
  doneView: DoneView | null;
  practice: { topic: string; first: number; fixed: number } | null; // a practice's summary (DESIGN 24)
}

// The commands of the run, each named by the button or key that calls it.
export interface Run {
  state: Readable<RunView | null>;
  start(mode: "learn" | "random"): void; // the home screen's and the done screen's buttons
  startDrill(topicId: string): void; // a topic's button on the Drills screen
  practice(): void; // Home's practice button (DESIGN 24): the items it offers, as a drill
  practiceAgain(): void; // the practice's summary: the same items again
  setOn(setId: string): Promise<void>; // the done screen switches the set it offers on and learns
  openSets(): void; // the done screen's Sets button ends the run
  close(): void; // the run's close button
  next(): void; // the sheet's "next"
  cardNext(): void; // the level-0 card's "next"
  dontKnow(): void;
  knowNow(): void; // "I know this"
  undoKnown(): void; // its toast's button
  snooze(): void; // the sheet's "Put off for an hour" (DESIGN 17)
  undoSnooze(): void; // its toast's button
  guessed(): void; // the sheet's "Guessed" (DESIGN 25)
  sitNext(): void; // on from a sitting's slot answered wrong
  hint(key: string): void; // a sentence's translation opens or closes ("<id>:<index>")
  gapHint(): void; // the bulb of level 5's sentence: its translation and the switch `tr` together (DESIGN 18)
  choose(i: number): void; // an option of the choice (level 1, a sentence card's level 1)
  fchoose(i: number): void; // an option of the forms choice
  // level 2: a letter key, a blank tapped, Backspace, "check"
  vowel(ch: string): void;
  vblank(i: number): void;
  clearVowel(): void;
  checkVowels(): void;
  // levels 3 and 4: a tile, a filled slot tapped, "check"
  tile(id: number): void;
  slot(i: number): void;
  checkTiles(): void;
  article(a: Article): void; // the article picked with the letters or the typed word
  artAnswer(a: Article): void; // the article exercise's tap is the answer
  // The typed word and the gap, a sitting's typed form: the text the field keeps while the exercise stays open (what
  // was typed after a note, "" for a retry), null otherwise.
  submitTyped(text: string): string | null;
  submitSlot(text: string): string | null;
  // A verb's gaps: `values` one per gap, `from` the gap with the focus (-1: none). Where the focus goes and whether
  // the values stay (not after a retry); null when answered or nothing happened.
  submitGaps(values: readonly string[], from: number): { keep: boolean; focus: number } | null;
  formsHint(): void; // the next stage of the verb's bulb, and the switch `tr` (DESIGN 18)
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

// The run with startOne, which no button of ui calls: the word card's debug button tries a noun's article exercise
// through it (da1.tryArt, mode "try"), and the tests open one exercise of a word in any mode. app.run is a Run; the
// debug helpers get this.
export interface RunInternal extends Run {
  startOne(id: string, level: ExerciseId, mode?: "try" | "learn" | "random"): void; // one exercise of one word
}

// `go` routes to a tab (the shell's go).
export function createRun(c: Ctx, go: (tab: Tab) => void): RunInternal {
  const { state, S, hub } = c;
  const flow = createFlow(c);
  const { canKnow, canSnooze, canGuess, autoPlay } = flow;

  // The sentence of the level-0 card: the first marked one, else the first one. A past card shows one of each
  // tense (DESIGN 16.2): its first Präteritum sentence, its first Perfekt one with `tense` "perf".
  const cardSentence = (id: string, tense: F.Tense): Sentence | null =>
    c.catalog.sentence(id, F.cardSentenceIndex(c.catalog.examples[id], c.catalog.word(id), tense));

  const view = hub.view((): RunView | null => {
    const r = state.run;
    if (!r) return null;
    const p = r.drill?.practice;
    const fixed = p ? [...p.right].filter((k) => p.wrong.has(k)).length : 0;
    return {
      mode: r.mode,
      seq: flow.seq(),
      done: r.done,
      ex: r.ex,
      fb: r.fb,
      sheet: sheetOf(c, r),
      badge: badgeOf(c, r),
      canKnow: canKnow(r),
      canSnooze: canSnooze(r),
      canGuess: canGuess(r),
      checkable: !!r.ex && checkable(r.ex),
      marks: r.ex && r.fb ? marksOf(r.ex) : null,
      card: r.ex?.screen === "0" ? cardSentence(r.ex.id, "pret") : null,
      cardPerf: r.ex?.screen === "0" ? cardSentence(r.ex.id, "perf") : null,
      day: { ...(S.days[c.today()] || ST.emptyDay()) },
      hints: new Set(state.hints),
      relearned: r.relearned,
      doneView: r.done && !p ? doneOf(c, r) : null,
      // the items answered right, the first time or after a wrong answer: one answered wrong may have gone with its
      // word (DESIGN 21) and is neither
      practice: r.done && p ? { topic: r.drill!.topic.id, first: p.right.size - fixed, fixed } : null,
    };
  });

  // While a tapped word's card is open, its backdrop covers the run's screen and the run's keys stop: no button or
  // key of the run acts (commands are total). The drill pause's own end (the timer) goes on.
  // the done screen is up (a practice's summary is no done screen: DESIGN 24)
  const doneScreen = (r: RunState | null): boolean => !!r?.done && !r.drill?.practice;
  return {
    state: view,
    ...createAnswers(c, flow),
    ...createInputs(c, flow),
    start(mode) {
      // The buttons are on home (no run, the learn tab) and on the done screen, as these screens offer them: home
      // learn while anything is active or new, home RANDOM from RANDOM_MIN learned words (or any when done), the
      // done screen only RANDOM, with any learned word.
      const r = state.run;
      if (r) {
        if (!doneScreen(r) || mode !== "random" || !doneOf(c, r).random) return;
      } else if (state.tab !== "learn" || !homeOffers(c)[mode]) return;
      flow.begin(mode);
      autoPlay();
      hub.changed();
    },
    // The done screen's button for the first set that is off: switched on (a built-in set loads first), then the
    // run starts again in learn, with no card spoken. Only while that done screen is still there when the set has
    // loaded (DESIGN 21): the learner may have left it meanwhile.
    async setOn(setId) {
      const r = state.run;
      if (!doneScreen(r) || doneOf(c, r!).more?.id !== setId) return;
      await c.catalog.switchSet(setId, true);
      if (state.run !== r) return hub.changed();
      flow.begin("learn");
      hub.changed();
    },
    openSets() {
      if (!doneScreen(state.run)) return; // the button is on the done screen
      state.run = null;
      go("sets");
    },
    // One exercise of one word, outside the learning flow. Mode "try" (?debug, the word page) is a one-off run: its
    // answer changes nothing stored, "next" and closing go back.
    startOne(id, level, mode = "try") {
      if (!c.catalog.word(id)) return;
      flow.beginOne(id, level, mode);
      hub.changed();
    },
    // The topics' buttons are on the Drills screen (no run), enabled with enough items.
    startDrill(topicId) {
      if (state.run || state.tab !== "drills") return;
      flow.beginDrill(topicId);
      hub.changed();
    },
    // Home's practice (DESIGN 24): on home with no run, when it offers one.
    practice() {
      const p = !state.run && state.tab === "learn" ? skillsToday(c).practice : null;
      if (!p) return;
      flow.beginDrill(p.id, p.keys);
      hub.changed();
    },
    // The summary's "another round": the items of the practice just done, those that are still items; its answers were
    // counted in the day already, so this round's only move each item's latest answer.
    practiceAgain() {
      const r = state.run;
      if (state.peek || !r?.done || !r.drill?.practice) return;
      const keys = r.drill.items.map((it) => it.key);
      if (!flow.beginDrill(r.drill.topic.id, keys, r.seen)) flow.endRun();
      hub.changed();
    },
    close() {
      if (!state.peek) flow.endRun();
    },
    next() {
      if (!state.peek) flow.goOn();
    },
    knowNow() {
      const r = state.run;
      if (state.peek || !r || !canKnow(r)) return;
      M.markLearned(c, r.ex!.id);
      flow.advanceRun();
      autoPlay();
      hub.changed();
    },
    undoKnown() {
      // the toast's button: there while the toast shows
      if (!M.undoOffered(c, "known")) return;
      M.undoKnown(c);
      if (state.run?.done) flow.advanceRun();
      hub.changed();
    },
    // The sheet's second button (DESIGN 17): the card is put off for an hour and the run goes on without it.
    snooze() {
      const r = state.run;
      if (state.peek || !r || !canSnooze(r)) return;
      M.snooze(c, r.ex!.id);
      const added = flow.advanceRun();
      if (state.undo?.kind === "snooze") state.undo.added = added; // taken back by the undo (DESIGN 17)
      autoPlay();
      hub.changed();
    },
    undoSnooze() {
      // the toast's button, as undoKnown's
      if (!M.undoOffered(c, "snooze")) return;
      M.undoSnooze(c);
      if (state.run?.done) flow.advanceRun();
      hub.changed();
    },
    // The sheet's "Guessed" (DESIGN 25): the right answer counts as "?", and the next exercise shows.
    guessed() {
      const r = state.run;
      if (state.peek || !r || !canGuess(r)) return;
      flow.takeBack();
      autoPlay();
      hub.changed();
    },
    sitNext() {
      const ex = state.run?.ex;
      if (state.peek || !ex || !isSitting(ex) || !ex.sit.shown) return; // "next" shows with the right form of a wrong answer
      flow.nextSlot();
      hub.changed();
    },
    // the bulb of the level-0 card, the sheet and the word card: the translation only, never the switch `tr`
    hint(key) {
      if (state.peek) return; // the bulbs are under the peek's backdrop (commands are total)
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
      flow.setTr(on);
      hub.changed();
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
        flow.setTr(true);
      } else if (!ex.infOpen) ex.infOpen = true;
      else {
        state.hints.delete(key);
        flow.setTr(false);
      }
      hub.changed();
    },
  };
}
