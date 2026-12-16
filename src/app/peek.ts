// The card of a word tapped in an example (DESIGN 11.4): the words of the loaded sets with that written form, the
// sentence's own word first, words of the enabled sets before the others. ui draws the sheet and its focus, and closes
// it on Escape.
import * as F from "../domain/forms.ts";
import type { Title, Word } from "../domain/types.ts";
import type { Ctx } from "./context.ts";
import type { Readable } from "./observable.ts";

export const PEEK_MAX = 6; // words shown in the sheet

// Where the token stands: at the `start` of a sentence, `mark` the asked word of an exercise, `own` the word the
// sentence belongs to.
export interface At {
  start: boolean;
  mark: boolean;
  own: string | null;
}

// The sheet: the token tapped and its words, each with its set, its group when the set has more than one, and `off`
// when it is not among the enabled words.
export interface PeekView {
  word: string;
  words: { word: Word; set: { id: string; title: Title }; group: { id: string; title: Title } | null; off: boolean }[];
}

export interface Peek {
  state: Readable<PeekView | null>;
  knows(word: string, at: At): boolean; // tapWord: the token looks tappable
  open(word: string, at: At): void; // tap
  close(): void; // peek-close
}

export function createPeek(c: Ctx): Peek {
  const { state, catalog, hub } = c;
  const lookup = (word: string, at: At): string[] =>
    F.lookupWord(catalog.lookup, word, {
      start: at.start,
      mark: at.mark,
      own: at.own,
      preferred: (id) => catalog.enabled.has(id),
    });

  // peekWordHTML
  const entryOf = (w: Word): PeekView["words"][number] => {
    const set = catalog.setById(w.set)!; // the word's set is loaded
    const group = catalog.groupOf(w);
    return {
      word: w,
      set: { id: set.id, title: set.title },
      group: group && set.set!.groups.length > 1 ? { id: group.id, title: group.title } : null,
      off: !catalog.enabled.has(w.id),
    };
  };

  const view = hub.view((): PeekView | null => {
    const p = state.peek;
    if (!p) return null;
    const words = p.ids.map((id) => catalog.word(id)).filter((w): w is Word => !!w);
    return { word: p.word, words: words.slice(0, PEEK_MAX).map(entryOf) };
  });

  return {
    state: view,
    knows: (word, at) => lookup(word, at).length > 0,
    open(word, at) {
      // a word of a sentence on the screen: an exercise's, the word card's, or the AI's text on a speaking card or
      // an entry of its history (DESIGN 23.3); the sheet covers them (Decision 10)
      const card = !state.run && state.tab === "words" && !!state.wordId && !!catalog.word(state.wordId);
      const speak = !state.run && state.tab === "speak" && ["card", "entry"].includes(state.speak.page);
      if (state.peek || !(state.run?.ex || card || speak)) return;
      const ids = lookup(word, at);
      if (!ids.length) c.toast({ code: "peek.none", word });
      else state.peek = { word, ids };
      hub.changed();
    },
    close() {
      if (!state.peek) return;
      state.peek = null;
      hub.changed();
    },
  };
}
