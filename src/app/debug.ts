// ?debug: the `da1` helpers (Decision 16 of the phase-4 plan). main.ts sets `window.da1` to them on index.html?debug,
// so the browser test reads and sets the app's state through them.
import type { Stored } from "../data/store.ts";
import * as E from "../domain/engine.ts";
import * as X from "../domain/exercises.ts";
import * as F from "../domain/forms.ts";
import type { Problem } from "../domain/sets.ts";
import type { Backup, Conj, SetSource, Word, WordState } from "../domain/types.ts";
import type { AddedEntry } from "./catalog.ts";
import type { AppState, Ctx } from "./context.ts";
import type { Exercise } from "./exercise.ts";
import type { DebugShift } from "./ports.ts";
import type { RunInternal } from "./run.ts";
import type { UpdateCheck } from "./shell.ts";
import { cardShown } from "./words.ts";

// A set as `da1.sets()` lists it; `problems` is undefined for a built-in set.
export interface DebugSet {
  id: string;
  builtin: boolean;
  loaded: boolean;
  on: boolean;
  problems: Problem[] | null | undefined;
  source: SetSource | null;
}

export interface DebugApi {
  state: Stored;
  words(): Word[];
  conj(id: string): Conj | null;
  peek(): AppState["peek"]; // the card of a tapped word: the token and its words' ids
  examples(): Record<string, string[]>;
  translations(): Record<string, (string | null)[]>;
  sets(): DebugSet[];
  order(): string[];
  allLoaded(): boolean;
  byId(id: string): Word | null;
  today(): string;
  lookup(word: string, opts?: Parameters<typeof F.lookupWord>[2]): string[];
  shiftDays(n: number): void;
  updateChecks(back?: number): number; // the update checks made on returning to the foreground
  exportData(): Backup; // the backup as the export writes it, stamped with real time
  current(): Exercise | null; // the exercise on the screen
  setLevel(id: string, step: number, reviewBits?: number): void; // the word at `step` with `reviewBits`, next
  again(id: string): void; // the word next, its state otherwise as it is
  restAll(): void; // every enabled word learned today, resting until tomorrow: the next start is "done"
  setTranslations(data: Record<string, (string | null)[]>): void; // replaces the sentences' translations
  fakeHistory(): void; // six months of plausible days for the statistics
  // The word card's debug buttons: the word put at a step (debug-level), its article exercise tried (debug-try).
  level(id: string, s: number): void;
  tryArt(id: string): void;
}

// `run` starts the article exercise the card's debug button tries.
export function createDebug(
  c: Ctx,
  shift: DebugShift,
  updateCheck: UpdateCheck,
  run: Pick<RunInternal, "startOne">,
): DebugApi {
  const { catalog, S, state, hub } = c;
  // A helper draws the screen again only without a run: the run's screen stays as it is (what changed is written all
  // the same)
  const drawn = (): void => {
    if (!state.run) hub.changed();
    else c.flush();
  };
  return {
    state: c.S,
    words: () => catalog.words,
    conj: (id) => catalog.word(id)?.conj ?? null,
    peek: () => c.state.peek,
    lookup: (word, opts = {}) =>
      F.lookupWord(catalog.lookup, word, { preferred: (id) => catalog.enabled.has(id), ...opts }),
    examples: () => catalog.examples,
    translations: () => catalog.translations,
    today: () => c.today(),
    sets: () =>
      catalog.sets.map((e) => ({
        id: e.id,
        builtin: e.builtin,
        loaded: !!e.set,
        on: catalog.setOn(e),
        problems: (e as Partial<AddedEntry>).problems,
        source: (e as Partial<AddedEntry>).rec?.source ?? null,
      })),
    order: () => catalog.order,
    allLoaded: () => catalog.allLoaded,
    byId: (id) => catalog.word(id) ?? null,
    shiftDays(n) {
      shift.shift(n);
      c.wake();
      c.hub.changed();
    },
    // `back` (ms) moves the last check into the past
    updateChecks: (back) => updateCheck.checks(back),
    exportData: () => c.deps.store.exportData(catalog.addedRecords(), new Date(c.deps.realClock.now())),
    current: () => (state.run ? state.run.ex : null),
    setLevel(id, step, reviewBits = 0) {
      E.placeAt(S.learn, id, step);
      S.learn.progress[id]!.reviewBits = reviewBits;
      c.save("learn");
      drawn();
    },
    // The word comes next, its state otherwise as it is (mistakes, right answers): a sitting or level 5 again. The
    // word shown last is forgotten, so the rule "never the word just shown" does not hold it back.
    again(id) {
      const state = S.learn.progress[id]!; // a word with progress
      state.nextTick = Math.min(0, ...Object.values(S.learn.progress).map((x) => x.nextTick)) - 1;
      S.learn.last = null;
      c.save("learn");
      drawn();
    },
    // Every enabled word learned today without a wrong answer and resting until tomorrow, with the memory state of
    // such a word (DESIGN 14.3, engine.learnFirst): the next start is "done". The shifted clock's day and time.
    restAll() {
      const today = c.today();
      const tomorrow = E.addDays(today, 1);
      for (const id of catalog.order) {
        const state: WordState = {
          ...E.fresh(0),
          step: E.reviewOf(catalog.trackOf(id)),
          intervalDays: 1,
          due: tomorrow,
          answers: 7,
          lastAnswerMs: c.deps.clock.now(),
        };
        S.learn.progress[id] = E.learnFirst(state, today);
      }
      c.save("learn");
      hub.changed();
    },
    // The translations replaced: the screen draws again only while a sentence is on it (ui keeps what was typed).
    setTranslations(data) {
      catalog.translations = data;
      if (!(state.run?.ex || (state.tab === "words" && state.wordId))) return;
      hub.changed();
    },
    // Six months of plausible days for the statistics page.
    fakeHistory() {
      const rng = E.seeded(7);
      const td = c.today();
      for (let i = 1; i < 182; i++) {
        if (rng() < 0.3) continue;
        const ex = E.randInt(rng, 5, 220);
        const learned = Math.floor((ex / 12) * rng());
        S.days[E.addDays(td, -i)] = {
          timeMs: ex * E.randInt(rng, 5000, 12000),
          exercises: ex,
          ok: Math.round(ex * (0.7 + 0.3 * rng())),
          new: Math.floor(ex / 10),
          learned,
          reviewed: rng() < 0.3 ? 0 : E.randInt(rng, 0, 25),
        };
      }
      c.save("days");
      hub.changed();
    },
    // debug-level: on the word's card, one button per step of its path
    level(id, s) {
      if (!cardShown(c, id)) return;
      const track = catalog.trackOf(id);
      if (!E.TRACKS[track].steps.includes(s)) return;
      E.placeAt(S.learn, id, s);
      c.save("learn");
      c.toast({ code: "level.badge", id, label: E.levelOf(track, s).label });
      hub.changed();
    },
    // debug-try: on a noun's card that has the article exercise, a one-off run of it
    tryArt(id) {
      if (!cardShown(c, id) || !X.hasArticleExercise(catalog.word(id))) return;
      run.startOne(id, X.ART);
    },
  };
}
