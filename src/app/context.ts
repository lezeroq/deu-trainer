// What every module of the app gets: the ports and data objects the app runs over
// (AppDeps), the state of the screens (AppState), and the context (Ctx) that carries
// both with the stored progress, the catalog and the change signal.
import type { Ai } from "../data/ai.ts";
import type { AddedSets } from "../data/addedSets.ts";
import type { Keys } from "../data/keys.ts";
import type { Abort } from "../data/ports.ts";
import type { SetFiles } from "../data/setFiles.ts";
import type { Store, Stored } from "../data/store.ts";
import type { AiCode } from "../domain/ai.ts";
import type { KeysUi } from "./ai.ts";
import type { EngineCtx } from "../domain/engine.ts";
import type { Cards } from "../domain/speak.ts";
import type { Catalog } from "./catalog.ts";
import type { SetsConfirm, SetsMessage, Toast } from "./codes.ts";
import type { Undo } from "./marks.ts";
import type { Hub } from "./observable.ts";
import type { Clock, DebugShift, Rng, Speech, Timers, Updates } from "./ports.ts";
import type { RunState } from "./run.ts";
import type { SpeakState } from "./speak.ts";
import type { Filter } from "./words.ts";

// `clock` is the ?debug-shiftable clock (the day, the engine, time tracking), `realClock` real time (the export's
// time, the stamps of an added set, the hourly update check); `version` the app's own version (js/version.js of its
// build), which the server's is compared with (DESIGN 19); `page` holds location.href and document.baseURI at the
// start; `debug` is the day shift, non-null exactly with ?debug; `ai` the AI client, `keys` its keys (in memory, from
// the vault), `abort` makes the signal that ends a call to it, `cards` the speaking cards (DESIGN 23).
export interface AppDeps {
  store: Store;
  addedSets: AddedSets;
  setFiles: SetFiles;
  clock: Clock;
  realClock: Clock;
  rng: Rng;
  timers: Timers;
  speech: Speech;
  updates: Updates;
  version: string;
  page: { href: string; baseURI: string };
  debug: DebugShift | null;
  ai: Ai;
  keys: Keys;
  abort: Abort;
  cards: Cards;
}

export type Tab = "learn" | "words" | "stats" | "settings" | "sets" | "drills" | "speak" | "ailog";

// The state of the screens and the start's status: `welcome` the first-start window (DESIGN 10.6) is open; `toast` the
// message shown; `toastUndo` the undo button of the toast shown (none once it hides: DESIGN 21); `update` a new version
// waits (the banner); `server` the server's version when it is another than the app's own (DESIGN 19), else null;
// `checking` the About button's check, or the banner's taking of a version, runs; `voice` a German voice is there (the
// speak buttons); `run` the learning run on the screen; `hints` the example sentences whose translation is open
// ("<id>:<index>"), closed with every exercise; `undo` the last "I know this", "Learn again" or "Put off for an hour",
// until the next answer; `lastSentence` word id -> the index of the gap sentence shown last; `lastBlanks` sentence card
// id -> the words blanked last time at its level 3 (in memory only: other words next time); `calSel` the day picked in
// the statistics' calendar (it stays picked across routes); `wordId` the word whose card is open on Words (it stays
// open across routes); `words` the list's filter, search and length; `peek` the card of a word tapped in an example:
// the token and the words it can be, or the AI's meaning of it (`gloss`); `confirm` the question open on Settings
// ("reset": reset the progress?), closed by routing; `sets` the Sets screen: the message after an add, an update or a
// delete (gone on another tab), the question open (closed by routing), the address typed, whether a link is being
// fetched and for which set (`syncing`: a Resync's set, whose Delete waits), and whether the added sets could not be
// read at the start (`unread`: no preset is offered in this visit); `speak` the Speak tab's page (speak.ts); `aiTest`
// Settings' key check: running, worked, or why not; `aiKeys` the vault's setup and unlock (ai.ts); `aiLogErrors` the
// AI request log shows only the failed attempts.
export interface AppState {
  status: "loading" | "failed" | "ready";
  hidden: boolean; // the page is hidden (visibilitychange)
  tab: Tab;
  welcome: boolean;
  toast: Toast | null;
  toastUndo: "known" | "reset" | "snooze" | null;
  update: boolean;
  server: string | null;
  checking: boolean;
  voice: boolean;
  run: RunState | null;
  hints: Set<string>;
  undo: Undo | null;
  lastSentence: Map<string, number>;
  lastBlanks: Map<string, number[]>;
  calSel: string | null;
  wordId: string | null;
  words: { filter: Filter; term: string; limit: number };
  peek: { word: string; ids: string[]; gloss?: string } | null;
  confirm: "reset" | null;
  sets: {
    msg: SetsMessage | null;
    confirm: SetsConfirm | null;
    link: string;
    busy: boolean;
    syncing: string | null;
    unread: boolean;
  };
  speak: SpeakState;
  aiTest: "busy" | "ok" | AiCode | null;
  aiKeys: KeysUi;
  aiLogErrors: boolean;
}

export interface Ctx {
  deps: AppDeps;
  S: Stored;
  save(...keys: (keyof Stored)[]): void; // marks the parts changed: written when the command ends (hub.changed)
  flush(): void; // writes the parts marked now (a command that ends without changed()); a failure is told at the next one
  wake(): void; // wakes the due words when home or the statistics show, and saves that (DESIGN 21.1)
  state: AppState;
  catalog: Catalog;
  hub: Hub;
  today(): string; // the day of the ?debug-shiftable clock
  engineCtx(): EngineCtx & { now: number }; // the engine's context for the learning flow, with the clock
  toast(t: Toast): void; // shows a toast (no notification: the command that shows it ends with changed())
  hideToast(): void;
}
