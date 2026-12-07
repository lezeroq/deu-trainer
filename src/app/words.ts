// The word list ("Слова", DESIGN 7) and the word's card (app.js's renderWordList, wordMatches, viewWordCard,
// dotsHTML, statusText), the card's "I know this" and "Learn again" with their undo, and the swipe's action
// (swipeAct). The swipe's pointer handling and animation, the search's 150 ms debounce and the list's scroll
// position stay in ui (Decision 7 of the phase-4 plan).
import * as E from "../domain/engine.ts";
import type { Track } from "../domain/engine.ts";
import * as X from "../domain/exercises.ts";
import * as F from "../domain/forms.ts";
import type { Title, Word, WordState } from "../domain/types.ts";
import type { Sentence } from "./catalog.ts";
import type { Ctx } from "./context.ts";
import * as M from "./marks.ts";
import type { Readable } from "./observable.ts";
import type { Run } from "./run.ts";

export const LIST_PAGE = 300; // words shown at once in the word list

export type Filter = "all" | "new" | "learning" | "learned";

// Six dots, one per level: `filled` up to the main level the word is at (all for a learned word), `done` learned.
export interface Dots {
  filled: number;
  done: boolean;
}

// What the card says of a word's state: new; resting until `due` (mastered or learned); in the queue at `level`,
// `learned` when it was learned and is back at its review stage.
export type Status =
  | { kind: "new" }
  | { kind: "resting"; mastered: boolean; due: string }
  | { kind: "learning"; level: string; learned: boolean };

// A row of the list; `reset`: the word has progress ("Learn again" by a swipe to the right).
export interface WordRow {
  word: Word;
  dots: Dots;
  reset: boolean;
}

// The word's card: `group` only when its set has more than one; `relearn` "Learn again" is offered (the word has
// progress); `debug` (?debug) the level buttons and whether a noun's article exercise can be tried; `hints` the
// sentences whose translation is open ("<id>:<index>", run.hint opens and closes them); `past` a present card's
// past card with its head line (DESIGN 16.4; a past card's present card is its word's `of`).
export interface WordCard {
  word: Word;
  past: { id: string; head: string } | null;
  dots: Dots;
  status: Status;
  set: { id: string; title: Title };
  group: { id: string; title: Title; order: number } | null;
  examples: Sentence[];
  relearn: boolean;
  debug: { steps: { s: number; label: string }[]; tryArt: boolean } | null;
  hints: ReadonlySet<string>;
}

// The Words screen: the list (`hits` the words found, `total` the enabled words, `rows` the ones shown, `more`
// there are more to show) and the card of the word opened, if any.
export interface WordsView {
  filter: Filter;
  term: string;
  hits: number;
  total: number;
  rows: WordRow[];
  more: boolean;
  card: WordCard | null;
}

export interface Words {
  state: Readable<WordsView>;
  filter(f: Filter): void; // word-filter
  search(term: string): void; // the search field's text (ui debounces it)
  more(): void; // words-more
  open(id: string): void; // open-word: a row of the list
  openLinked(id: string): void; // open-linked: a past card's present card, or a present card's past card
  close(): void; // close-word: the card's back button
  markKnown(id: string): void; // know: the card's "I know this"
  relearn(id: string): void; // relearn: the card's "Learn again"
  undoKnown(): void; // undo-known: the toast's button
  undoReset(): void; // undo-reset: the toast's button
  swipe(id: string, side: "know" | "reset"): void; // swipeAct's action: a row's button or a full swipe
}

// The level a learner sees for a word's state (levelFor).
const levelFor = (e: WordState, track: Track): { label: string; bucket: number } =>
  E.levelOf(track, Math.min(e.s, E.reviewOf(track)));

// dotsHTML
export function dotsOf(e: WordState | undefined, track: Track): Dots {
  const filled = !e ? 0 : e.iv >= 1 ? E.LEVEL_BUCKETS : levelFor(e, track).bucket;
  return { filled, done: !!e && e.iv >= 1 };
}

// statusText
export function statusOf(e: WordState | undefined, track: Track, today: string): Status {
  if (!e) return { kind: "new" };
  if (E.isResting(e, today)) return { kind: "resting", mastered: E.wordStatus(e) === "mastered", due: e.due! };
  const level = levelFor(e, track).label;
  return { kind: "learning", level, learned: e.iv >= 1 && e.s >= E.reviewOf(track) };
}

// wordMatches: the filter by state, then the term in the German word (umlauts may be spelled out; a past card's head
// line, both forms) or the gloss.
function wordMatches(e: WordState | undefined, w: Word, term: string, filter: Filter): boolean {
  if (filter === "new" && e) return false;
  if (filter === "learning" && !(e && e.iv === 0)) return false;
  if (filter === "learned" && !(e && e.iv >= 1)) return false;
  if (!term) return true;
  const de = F.isPast(w) ? F.pastHead(w) : w.w;
  return X.fold(de).includes(X.fold(term)) || w.ru.toLowerCase().includes(term.toLowerCase());
}

// viewWords: the card of `wordId` while it is a word of the loaded sets, else the list.
const cardWord = (c: Ctx): Word | undefined => (c.state.wordId ? c.catalog.word(c.state.wordId) : undefined);
const onWords = (c: Ctx): boolean => !c.state.run && c.state.tab === "words";

// The card of word `id` is on the screen and its buttons can be tapped: not under the peek's backdrop while a tapped
// word's card is open (Decision 10). The debug buttons (debug.ts) are the card's too.
export const cardShown = (c: Ctx, id: string): boolean =>
  onWords(c) && c.state.wordId === id && !!cardWord(c) && !c.state.peek;

// `undoKnown` is the run's: the undo of "I know this" is one action wherever its toast was raised.
export function createWords(c: Ctx, run: Pick<Run, "undoKnown">): Words {
  const { state, S, catalog, hub } = c;
  const listShown = (): boolean => onWords(c) && !cardWord(c);

  const hits = (): Word[] => {
    const term = state.words.term.trim();
    return catalog.enabledWords.filter((w) => wordMatches(S.learn.progress[w.id], w, term, state.words.filter));
  };
  const shown = (id: string): boolean =>
    hits()
      .slice(0, state.words.limit)
      .some((w) => w.id === id);

  const rowOf = (w: Word): WordRow => {
    const e = S.learn.progress[w.id];
    return { word: w, dots: dotsOf(e, catalog.trackOf(w.id)), reset: !!e };
  };

  function cardOf(w: Word): WordCard {
    const e = S.learn.progress[w.id];
    const track = catalog.trackOf(w.id);
    const entry = catalog.setById(w.set)!; // the word's set is loaded
    const group = catalog.groupOf(w);
    const past = catalog.pastOf(w.id);
    return {
      word: w,
      past: past ? { id: past.id, head: F.pastHead(past) } : null,
      dots: dotsOf(e, track),
      status: statusOf(e, track, c.today()),
      set: { id: entry.id, title: entry.title },
      group: group && entry.set!.groups.length > 1 ? { id: group.id, title: group.title, order: group.order } : null,
      examples: (catalog.examples[w.id] || []).map((text, idx) => ({ text, idx, ru: catalog.translation(w.id, idx) })),
      relearn: !!e,
      debug: c.deps.debug
        ? {
            steps: E.TRACKS[track].steps.map((s) => ({ s, label: E.levelOf(track, s).label })),
            tryArt: X.hasArticleExercise(w),
          }
        : null,
      hints: new Set(state.hints),
    };
  }

  const view = hub.view((): WordsView => {
    const found = hits();
    const w = cardWord(c);
    return {
      filter: state.words.filter,
      term: state.words.term,
      hits: found.length,
      total: catalog.order.length,
      rows: found.slice(0, state.words.limit).map(rowOf),
      more: found.length > state.words.limit,
      card: w ? cardOf(w) : null,
    };
  });

  return {
    state: view,
    filter(f) {
      if (!listShown()) return; // the filter's buttons are on the list (Decision 10)
      state.words.filter = f;
      state.words.limit = LIST_PAGE;
      hub.changed();
    },
    search(term) {
      if (!listShown()) return;
      state.words.term = term;
      state.words.limit = LIST_PAGE;
      hub.changed();
    },
    more() {
      if (!listShown() || hits().length <= state.words.limit) return; // "more" shows while words are left
      state.words.limit += LIST_PAGE;
      hub.changed();
    },
    open(id) {
      if (!listShown() || !shown(id)) return; // a row of the list on the screen
      state.hints = new Set();
      state.wordId = id;
      hub.changed();
    },
    // The page of the word a card links to: from a past card its present card, from a present card its past card,
    // also when that word is in a group or set that is off (DESIGN 16.4). Back goes to the list.
    openLinked(id) {
      const w = state.wordId ? cardWord(c) : undefined;
      if (!w || !cardShown(c, w.id) || (w.of?.id !== id && catalog.pastOf(w.id)?.id !== id)) return;
      state.hints = new Set();
      state.wordId = id;
      hub.changed();
    },
    close() {
      if (!state.wordId || !cardShown(c, state.wordId)) return;
      state.wordId = null;
      hub.changed();
    },
    markKnown(id) {
      if (!cardShown(c, id)) return;
      M.markLearned(c, id);
      hub.changed();
    },
    relearn(id) {
      if (!cardShown(c, id) || !S.learn.progress[id]) return; // "Learn again" shows with progress only
      M.relearn(c, id);
      hub.changed();
    },
    undoKnown: () => run.undoKnown(),
    undoReset() {
      // the toast's button: there until a newer toast replaces it (the toast's end only hides it)
      if (state.undo?.kind !== "reset" || state.toastUndo !== "reset") return;
      M.undoReset(c);
      hub.changed();
    },
    swipe(id, side) {
      if (!listShown() || !shown(id)) return;
      if (side === "know") M.markLearned(c, id);
      else if (S.learn.progress[id]) M.relearn(c, id);
      else return; // a new word does not move to the right: no "Learn again"
      hub.changed();
    },
  };
}
