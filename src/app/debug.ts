// ?debug: the `da1` helpers with app.js's names, arguments and results (Decision 16 of the phase-4 plan). main.ts
// sets `window.da1` to them on next.html?debug, so the browser test reads both pages through the same helpers.
import type { Stored } from "../data/store.ts";
import * as F from "../domain/forms.ts";
import type { Problem } from "../domain/sets.ts";
import type { Backup, Conj, SetSource, Word } from "../domain/types.ts";
import type { AddedEntry } from "./catalog.ts";
import type { AppState, Ctx } from "./context.ts";
import type { DebugShift } from "./ports.ts";
import type { UpdateCheck } from "./shell.ts";

// A set as `da1.sets()` lists it; `problems` is undefined for a built-in set (app.js's entry has none).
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
}

export function createDebug(c: Ctx, shift: DebugShift, updateCheck: UpdateCheck): DebugApi {
  const { catalog } = c;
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
      c.hub.changed();
    },
    // `back` (ms) moves the last check into the past
    updateChecks: (back) => updateCheck.checks(back),
    exportData: () => c.deps.store.exportData(catalog.addedRecords(), new Date(c.deps.realClock.now())),
  };
}
