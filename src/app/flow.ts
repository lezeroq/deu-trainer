// The run's flow (learn, RANDOM, a drill, a one-off exercise): a run starts, the next exercise is built, an answer
// is recorded (the engine, the day's statistics, a drill's record) and opens the sheet, a sitting goes from slot to
// slot, the run ends. These are the run's inner steps, with no guard of their own: the commands of run.ts,
// answers.ts and inputs.ts check that their button or key is there (on the screen, not under the peek) before they
// call one, and end with the change signal.
import * as D from "../domain/drills.ts";
import type { DrillItem } from "../domain/drills.ts";
import * as E from "../domain/engine.ts";
import type { ExerciseId } from "../domain/exercises.ts";
import * as F from "../domain/forms.ts";
import * as SK from "../domain/skills.ts";
import * as ST from "../domain/stats.ts";
import { hintKey } from "./catalog.ts";
import type { Ctx } from "./context.ts";
import { buildExercise, prepSlot } from "./exercise.ts";
import type { Exercise, SittingExercise } from "./exercise.ts";
import * as M from "./marks.ts";
import type { Feedback, Guess, Mode, RunState } from "./run.ts";

export const DRILL_PAUSE = 700; // a drill moves on by itself this long after a right answer (DESIGN 12.5)

// What an answer gave besides right or wrong (Feedback): what was given, "don't know", another form of the verb, a
// sentence card's words typed with a typo, a wrong article forgiven.
// `articleOk`: the article picked was right, where one was asked (levels 3, 4 and 5a: the skill of DESIGN 24).
export type Given = Partial<Pick<Feedback, "unknown" | "wrongForm" | "typos" | "forgiven">> & {
  given?: string | null;
  articleOk?: boolean;
};

// The exercise of one screen (or several): Of<"5" | "5a">.
export type Of<S extends Exercise["screen"]> = Extract<Exercise, { screen: S }>;

export const isSitting = (ex: Exercise): ex is SittingExercise => ex.screen === "fc" || ex.screen === "ft";

// The sentence a word is put into (level 5, step 7), if the exercise has one.
const gapSentence = (ex: Exercise): Of<"5" | "fs">["sentence"] => ("sentence" in ex ? ex.sentence : null);

// what is spoken of a word: with its article, a past card's two forms (DESIGN 16.4)
export const spoken = (ex: Exercise): string => F.headOf(ex.word, ", ");

export interface Flow {
  seq: () => number; // exercises built so far: ui draws a new exercise when it grows
  begin: (mode: Mode) => void; // a run of learn or RANDOM starts with its first exercise
  // a drill starts, when its topic has enough items; with `keys` Home's practice of them, `seen` the items it counted
  beginDrill: (topicId: string, keys?: readonly string[], seen?: Set<string>) => boolean;
  beginOne: (id: string, level: ExerciseId, mode: Mode) => void; // one exercise of one word
  advanceRun: () => string[]; // the next exercise; the words introduced
  record: (correct: boolean, given?: Given) => void; // the answer of the exercise on the screen
  recordSlot: (correct: boolean, given?: string | null) => void; // the answer of a sitting's slot
  nextSlot: () => void; // the next slot of a sitting, or its end
  goOn: () => void; // on from the sheet (or a drill's pause): the next exercise, with the change signal
  endRun: () => void; // the run ends and home shows again, with the change signal
  autoPlay: () => void; // the level-0 card is spoken when it shows (the setting)
  asked: <S extends Exercise["screen"]>(...screens: S[]) => Of<S> | null;
  canKnow: (r: RunState) => boolean;
  canSnooze: (r: RunState) => boolean;
  canGuess: (r: RunState) => boolean;
  takeBack: () => void; // the right answer on the sheet recorded as "?" instead (DESIGN 25), the next exercise
  setTr: (on: boolean) => void;
}

export function createFlow(c: Ctx): Flow {
  const { state, S, hub, deps } = c;
  let seq = 0; // exercises built
  let drillTimer = (): void => {}; // cancels the pause after a drill's right answer

  // A new exercise. One that puts a word into a sentence (level 5, step 7) opens with the sentence's translation
  // while the switch `tr` is on (DESIGN 18); the open translations were closed before (advanceRun, beginOne).
  const build = (id: string, level: ExerciseId, item: DrillItem | null = null): Exercise => {
    seq++;
    const ex = buildExercise(c, id, level, item);
    const s = gapSentence(ex);
    if (S.settings.tr && s?.ru) state.hints.add(hintKey(ex.id, s.idx));
    return ex;
  };
  // A judged answer of the learning run into the card's last answers `recentWrongBits` (DESIGN 17), saved with the
  // answer. The level-0 card is no question and leaves them; RANDOM, a drill and a one-off exercise never get here.
  const tally = (r: RunState, ex: Exercise, correct: boolean): void => {
    const e = S.learn.progress[ex.id];
    if (r.mode === "learn" && ex.level !== "0" && e) E.noteAnswer(e, !correct);
  };
  // A graded answer of an item that the app checked explicitly (DESIGN 24): the first in this run counts in the day,
  // every one is the item's latest. Saved with the answer.
  const skill = (r: RunState, topic: string, key: string, correct: boolean): void => {
    const seen = (r.seen ??= new Set());
    const first = !seen.has(`${topic} ${key}`);
    seen.add(`${topic} ${key}`);
    SK.note(S.skills, topic, key, correct, first, c.today(), deps.clock.now());
    c.save("skills");
  };
  // An answer ends the undo on offer (DESIGN 17), with its toast; a drill's answer leaves it.
  const endUndo = (): void => {
    if (!state.undo) return;
    state.undo = null;
    c.hideToast();
  };

  function autoPlay(): void {
    const ex = state.run?.ex;
    if (S.settings.autoplay && ex && ex.screen === "0") deps.speech.speak(spoken(ex));
  }

  // A run starts: the undo on offer goes (DESIGN 21), as with every run (beginDrill, beginOne).
  function begin(mode: Mode): void {
    M.dropUndo(c);
    state.run = { mode, ex: null, fb: null, done: false, relearned: 0 };
    advanceRun();
  }

  // The next exercise of the run; learn is saved before it shows (the engine introduces and wakes words). Returns
  // the words introduced.
  function advanceRun(): string[] {
    const r = state.run!;
    r.fb = null;
    delete r.guess;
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

  // The stores' part of an answer: the engine (learn, RANDOM), the day's statistics, the article's skill; saved.
  function apply(r: RunState, ex: Exercise, correct: boolean, extra: Given): Feedback["res"] {
    if (r.mode === "try") return {}; // a one-off run: nothing in learn or the day's statistics
    const ctx = c.engineCtx();
    let res: Feedback["res"];
    if (r.mode === "random") {
      res = E.randomAnswer(S.learn, ex.id, correct, ctx);
      if (res.relearn) r.relearned++;
      ST.countAnswer(S.days, c.today(), correct, {});
    } else {
      const out = E.answer(S.learn, ex.id, ex.level, correct, ctx);
      ST.countAnswer(S.days, c.today(), correct, out);
      tally(r, ex, correct);
      res = out;
    }
    if (extra.articleOk !== undefined) {
      const it = D.articleItem(ex.id);
      skill(r, it.topic, it.key, extra.articleOk);
    }
    c.save("learn", "days");
    return res;
  }

  // What a right answer is about to change, for "Guessed" (DESIGN 25): the word's state, the tick, the day's counters
  // (its time goes on), and with an article the skills and the run's items counted. Copies, held while the sheet shows.
  function before(r: RunState, id: string, day: string, skills: boolean): Guess {
    const copy = <T>(x: T): T => (x === undefined ? x : (JSON.parse(JSON.stringify(x)) as T));
    return {
      tick: S.learn.tick,
      last: S.learn.last,
      entry: copy(S.learn.progress[id]),
      day,
      counts: { ...(S.days[day] ?? ST.emptyDay()) },
      ...(skills ? { skills: copy(S.skills), seen: r.seen && new Set(r.seen) } : {}),
    };
  }

  // Records the answer of the current exercise and opens the feedback sheet (level 0 in learn: goes straight on). A
  // right answer of learn or RANDOM keeps what it changed while its sheet shows (`guess`, DESIGN 25).
  function record(correct: boolean, extra: Given = {}): void {
    const r = state.run!,
      ex = r.ex;
    if (!ex || r.fb) return;
    if (r.mode === "drill") return drillAnswer(correct, extra);
    endUndo();
    const guess =
      correct && (r.mode === "learn" || r.mode === "random") && ex.level !== "0"
        ? before(r, ex.id, c.today(), extra.articleOk !== undefined)
        : null;
    const res = apply(r, ex, correct, extra);
    if (ex.level === "0" && r.mode === "learn") {
      advanceRun();
      autoPlay();
      return;
    }
    r.fb = { correct, res, given: extra.given ?? null, unknown: !!extra.unknown, wrongForm: !!extra.wrongForm };
    if (guess) r.guess = guess;
    if (correct && extra.typos?.length) r.fb.typos = extra.typos;
    if (correct && extra.forgiven) r.fb.forgiven = true;
    if (S.settings.autoplay) deps.speech.speak(spoken(ex));
  }

  // "Guessed" (DESIGN 25): what the right answer on the sheet changed goes back, the exercise is recorded as "?" would
  // have recorded it, and the next exercise shows (no sheet).
  function takeBack(): void {
    const r = state.run!,
      ex = r.ex!,
      g = r.guess!;
    S.learn.tick = g.tick;
    S.learn.last = g.last;
    if (g.entry) S.learn.progress[ex.id] = g.entry;
    else delete S.learn.progress[ex.id];
    S.days[g.day] = { ...g.counts, timeMs: S.days[g.day]?.timeMs ?? g.counts.timeMs };
    if (g.skills) {
      S.skills = g.skills;
      if (g.seen) r.seen = g.seen;
      else delete r.seen;
      c.save("skills");
    }
    apply(r, ex, false, { unknown: true });
    advanceRun();
  }

  // One answered question of a sitting: it counts as an exercise at once. Right: the next slot; wrong: the right
  // form is shown until "next"; the third mistake of the step ends the sitting (one step back).
  function recordSlot(correct: boolean, given: string | null = null): void {
    const r = state.run!,
      ex = r.ex;
    if (!ex || !isSitting(ex) || r.fb || ex.sit.shown) return;
    if (r.mode === "drill")
      return drillAnswer(correct, {
        given,
        unknown: given === null,
        wrongForm: ex.screen === "ft" && ex.verdict === "form",
      });
    endUndo();
    const res = E.answerSlot(S.learn, ex.id, correct, c.engineCtx());
    ST.countAnswer(S.days, c.today(), correct, res);
    tally(r, ex, correct);
    c.save("learn", "days");
    if (given !== null) {
      const it = D.slotItem(ex.id, ex.slot); // "don't know" (no form given) is no graded answer
      skill(r, it.topic, it.key, correct);
    }
    ex.sit.results.push({ slot: ex.slot, ok: correct, given });
    if (res.dropped) {
      r.fb = { correct: false, res, given: null, unknown: false, wrongForm: false, sitting: true };
      return;
    }
    if (correct) return nextSlot();
    ex.sit.shown = true;
  }

  // The next question, or the end of the sitting: all right passes the step, otherwise it is asked again later.
  function nextSlot(): void {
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

  // A topic of the Drills screen with enough items of the enabled words; false when it has too few. With `keys`, Home's
  // practice (DESIGN 24): those of its items, each asked until it is answered right; false when none is an item now.
  // `seen`: the items another round's run already counted in the day (24.3: a round only moves their latest answer).
  function beginDrill(topicId: string, keys?: readonly string[], seen?: Set<string>): boolean {
    const topic = D.topicById(topicId);
    let items = topic ? topic.items(c.catalog.enabledWords, S.learn.progress) : [];
    if (keys) items = items.filter((it) => keys.includes(it.key));
    if (!topic || items.length < (keys ? 1 : D.DRILL_MIN)) return false;
    M.dropUndo(c);
    state.run = {
      mode: "drill",
      ex: null,
      fb: null,
      done: false,
      relearned: 0,
      ...(seen ? { seen } : {}),
      drill: { topic, items, run: D.newRun(), ...(keys ? { practice: { right: new Set(), wrong: new Set() } } : {}) },
    };
    advanceRun();
    return true;
  }

  // The next item (12.2), shown by the exercise its topic names, built as in learning; none left ends the run. A
  // practice asks the items not yet answered right; when none is left, its summary shows (`done`).
  function drillAdvance(r: RunState): void {
    drillTimer();
    const d = r.drill!;
    const p = d.practice;
    const items = p ? d.items.filter((it) => !p.right.has(it.key)) : d.items;
    d.item = D.nextItem(items, S.drills[d.topic.id] || {}, d.run, deps.rng);
    r.ex = d.item ? build(d.item.id, d.topic.exercise(d.item), d.item) : null;
    if (r.ex) return;
    if (p) r.done = true;
    else state.run = null;
  }

  // An answer in a drill (12.3): the item's record and the day's statistics as in RANDOM; the learning state stays
  // as it is, and so does the undo. Right: confirmed in place (no sheet), the next exercise after DRILL_PAUSE or on
  // a tap; wrong: the feedback sheet, which waits for "next".
  function drillAnswer(correct: boolean, extra: Given): void {
    const r = state.run!,
      ex = r.ex!,
      d = r.drill!,
      item = d.item!;
    D.record(S.drills, d.topic.id, item.key, correct, c.today());
    D.noteAnswer(d.run, item, correct, deps.rng);
    ST.countAnswer(S.days, c.today(), correct, {});
    c.save("drills", "days");
    if (!extra.unknown) skill(r, d.topic.id, item.key, correct); // "?" is no graded answer (DESIGN 24)
    if (d.practice) (correct ? d.practice.right : d.practice.wrong).add(item.key);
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
        if (state.run === r && r.fb?.quiet) goOn();
      });
  }

  // One exercise of one word, outside the learning flow (mode "try": nothing stored or counted).
  function beginOne(id: string, level: ExerciseId, mode: Mode): void {
    M.dropUndo(c);
    state.run = { mode, ex: null, fb: null, done: false, relearned: 0 };
    state.hints = new Set();
    state.run.ex = build(id, level);
  }

  // The sheet's "next", a tap during a drill's pause, or the pause's end.
  function goOn(): void {
    const r = state.run;
    if (!r?.fb) return; // "next" is on the sheet, or a drill's right answer
    if (r.mode === "try") return endRun(); // a one-off run ends after its one exercise
    advanceRun();
    autoPlay();
    hub.changed();
  }

  function endRun(): void {
    if (!state.run) return; // the button is only on a run's screens
    state.run = null;
    c.wake(); // home shows again
    hub.changed();
  }

  // The exercise on the screen when it is one of `screens` and not answered yet (its inputs lock with the sheet),
  // and not under the peek's backdrop.
  function asked<S extends Exercise["screen"]>(...screens: S[]): Of<S> | null {
    const r = state.run,
      ex = r?.ex;
    return ex && !r.fb && !state.peek && (screens as string[]).includes(ex.screen) ? (ex as Of<S>) : null;
  }

  return {
    seq: () => seq,
    begin,
    beginDrill,
    beginOne,
    advanceRun,
    record,
    recordSlot,
    nextSlot,
    goOn,
    endRun,
    autoPlay,
    asked,
    // the article exercise has no "I know this", nor has a drill (badge)
    canKnow: (r) => !!r.ex && !r.fb && r.mode !== "drill" && r.ex.screen !== "art",
    // the sheet after a wrong answer in learn, the card with SNOOZE_AFTER or more wrong of its last answers (DESIGN 17)
    canSnooze: (r) => r.mode === "learn" && !!r.ex && !!r.fb && !r.fb.correct && E.mayPutOff(S.learn.progress[r.ex.id]),
    // the sheet of a right answer that keeps what it changed (record: learn or RANDOM, no level-0 card, no sitting)
    canGuess: (r) => !!r.ex && !!r.fb && !!r.guess,
    takeBack,
    // The switch `tr` (DESIGN 18), stored with the settings at once.
    setTr(on) {
      S.settings.tr = on;
      c.save("settings");
    },
  };
}
