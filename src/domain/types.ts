// The types of the stored data and of a word set (docs/design/ARCHITECTURE.md, Layers: domain). Each type says
// the check that defines it: `checkBackup` in src/data/backup.ts for what is stored, `checkSet` in sets.ts
// for a set file. A field is optional exactly when that check lets it be absent.

import type { Skills } from "./skills.ts";
import type { Speak } from "./speak.ts";

// Randomness as the pure modules take it: floats in [0, 1), as Math.random or engine `seeded()` give them.
export type Rng = () => number;

// The interface languages in the picker's order (checkBackup: `lang`).
export const LANG_IDS = ["ru", "en"] as const;

// An interface language; LANG_IDS is the list of interface languages that the backup check and LANGS of
// src/i18n/i18n.ts share.
export type Lang = (typeof LANG_IDS)[number];

// A colour theme: THEMES of checkBackup.
export type Theme = "system" | "light" | "dark";

// An article: `exercises.ARTICLES`, the `a` of a word.
export type Article = "der" | "die" | "das";

// A person of the present tense: forms SLOTS, the keys checkSet lets a `conj` have.
export type Slot = "ich" | "du" | "er" | "wir" | "ihr";

// The present tense of a forms word by person (checkSet: `conj`, at least MIN_SLOTS of the SLOTS).
export type Conj = Partial<Record<Slot, string>>;

// A word's learning state as the code holds it (engine.ts). Stored as StoredWordState, with short keys (src/data/
// stored.ts turns one into the other); each field below names its stored key.
export interface WordState {
  step: number; // `s`: the step on the word's path: 0..5, a forms word or a past card 0..7
  mistakes: number; // `f`: wrong answers at this step since it was reached (a drop clears them)
  nextTick: number; // `at`: the learn.tick from which the word may be asked again (the queue's order)
  reviewBits: number; // `p`: the review stage's exercises passed, BIT_GAP (5) and BIT_RECALL (5a); 0 on other paths
  intervalDays: number; // `iv`: the rest in days, 0..MAX_IV (0: never learned, or dropped out of the review stage)
  due: string | null; // `due`: the day the rest ends
  clean: boolean; // `clean`: no wrong answer since the word last woke, rested or reached its last step
  answers: number; // `n`: answers
  wrongAnswers: number; // `w`: wrong answers, at most `answers`
  lastAnswerMs: number; // `t`: the clock (ms since the epoch) at the last answer; 0 before one
  stability?: number; // `st`: the memory state of DESIGN 14.2: stability (days)
  difficulty?: number; // `df`: difficulty, 1..10
  lastReviewDay?: string; // `lr`: the day of the answer that last set stability and difficulty
  // `sn`: put off until this time, ms since the epoch (DESIGN 17); gone with the next answer or mark
  snoozedUntilMs?: number;
  // `wr`: the last 7 judged answers of the learning run, bit 0 the latest, 1 wrong (DESIGN 17); absent: 0
  recentWrongBits?: number;
}

// learn.progress: progress key "<set id>:<word id>" -> the word's state.
export type Progress = Record<string, WordState>;

// The part `learn` as the code holds it (stored as StoredLearn).
export interface Learn {
  tick: number;
  last: string | null;
  progress: Progress;
}

// The statistics of one day as the code holds them (stored as StoredDayStats).
export interface DayStats {
  timeMs: number; // `ms`: time spent
  exercises: number; // `ex`: exercises answered
  ok: number;
  new: number;
  learned: number;
  reviewed: number;
}

// The part `days`: day "YYYY-MM-DD" -> its statistics.
export type Days = Record<string, DayStats>;

// The record of one drill item as the code holds it (stored as StoredDrillRecord).
export interface DrillRecord {
  answers: number; // `n`: at least 1
  wrongAnswers: number; // `w`: at most `answers`
  lastDay: string; // `d`: the day of the last answer
  lastWrong: 0 | 1; // `x`: 1 when the last answer was wrong
}

// The part `drills`: topic id -> item key -> record.
export type Drills = Record<string, Record<string, DrillRecord>>;

/* ---------------- the stored shape: short keys, as localStorage "da1:v2:*" and a backup hold them ---------------- */

// One entry of the stored learn.progress (checkBackup: WORD_KEYS, MEMORY_KEYS all three or none, `sn` and `wr`
// optional, as wordProblem says). The names in code: WordState.
export interface StoredWordState {
  s: number;
  f: number;
  at: number;
  p: number;
  iv: number;
  due: string | null;
  clean: boolean;
  n: number;
  w: number;
  t: number;
  st?: number;
  df?: number;
  lr?: string;
  sn?: number;
  wr?: number;
}

// The stored part `learn` (checkBackup: exactly tick, last, progress).
export interface StoredLearn {
  tick: number;
  last: string | null;
  progress: Record<string, StoredWordState>;
}

// The stored statistics of one day (checkBackup: DAY_KEYS, all counts). The names in code: DayStats.
export interface StoredDayStats {
  ms: number;
  ex: number;
  ok: number;
  new: number;
  learned: number;
  reviewed: number;
}

// The stored record of one drill item (checkBackup: DRILL_KEYS, drillRecordOk). The names in code: DrillRecord.
export interface StoredDrillRecord {
  n: number;
  w: number;
  d: string;
  x: 0 | 1;
}

// The stored part `settings` (src/data/: DEFAULT_SETTINGS and SETTING_KEYS; the values as checkBackup checks them).
export interface Settings {
  lang: Lang;
  sets: Record<string, boolean>; // set id -> on/off chosen by the learner
  autoplay: boolean;
  theme: Theme;
  groupsOff?: Record<string, true>; // "<set id>:<group id>" -> true
  retention?: number; // one of engine TARGETS
  tr?: boolean; // the translation of a gap's sentence opens by itself (DESIGN 18); absent means false
  forgiveArticle?: boolean; // a right word with a wrong article counts as right (DESIGN 20); absent means false
}

// Where an added set came from (checkBackup: sourceOk): a file the learner chose, or a link (http or https).
export type SetSource = { kind: "file"; name: string } | { kind: "url"; url: string };

// An entry of a backup's `sets` (checkBackup: id, file, source); `file` is the set file as stored, passing checkSet.
export interface BackupSet {
  id: string;
  file: unknown;
  source: SetSource;
}

// An IndexedDB record of an added set (store "sets", key path id): times in ms.
export interface AddedSet extends BackupSet {
  added: number;
  updated: number;
}

// A backup's `settings` (checkBackup: every field may be absent; applyBackup fills in DEFAULT_SETTINGS).
export type BackupSettings = Partial<Settings>;

// A backup, format 2 (checkBackup: TOP_KEYS; drills optional).
export interface Backup {
  app: "deu-trainer";
  format: 2;
  exported: string;
  settings: BackupSettings;
  learn: StoredLearn;
  days: Record<string, StoredDayStats>;
  drills?: Record<string, Record<string, StoredDrillRecord>>;
  speak?: Speak;
  skills?: Skills;
  sets: BackupSet[];
}

// A title in a set file after checkSet (title()): a text, or texts by language.
export type Title = string | Record<string, string>;

// A group of a set after checkSet (GROUP_KEYS, with the defaults filled in).
export interface SetGroup {
  id: string;
  title: Title;
  order: number;
}

// The helper of a past card's Perfekt (checkSet: `aux`, forms AUX).
export type Aux = "haben" | "sein";

// A past card's wrong options for its levels 1 and 2 (checkSet: `wrong`, each list non-empty, none a right form).
export interface PastWrong {
  pret: string[]; // in the er form
  perf: string[]; // helper of er plus participle
}

// A word of a set after checkSet (WORD_KEYS; every optional field present except f and conj, and the fields of a
// past card, DESIGN 16.1, which only a past card has: `of`, `pret`, `aux`, `pp`, `wrong`, all of them).
export interface SetWord {
  id: string;
  group: string;
  w: string;
  ru: string;
  pos: string;
  a: Article[];
  pl: string | null;
  fem: string | null;
  forms: string[];
  ex: [string, string | null][]; // [german, russian | null]
  f?: number;
  conj?: Conj;
  of?: string; // the id of the verb's present card in the same set (a word with conj)
  pret?: Conj; // the Präteritum by person, er among them and equal to `w`
  aux?: Aux;
  pp?: string; // the Partizip II
  wrong?: PastWrong;
}

// A set file as checkSet accepted it: the normalised set (SET_KEYS).
export interface SetFile {
  format: number;
  id: string;
  title: Title;
  groups: SetGroup[];
  words: SetWord[];
}

// A stem-vowel change of du and er (forms vowelChange), a word's `vc`.
export interface VowelChange {
  pattern: string;
  from: string;
  to: string;
  deviates: boolean;
  drill: Slot[];
  rows: Slot[];
}

// The present card of a past card as the app holds it: its progress key, its infinitive and its gloss.
export interface PresentOf {
  id: string;
  w: string;
  ru: string;
}

// A word as the app holds it (the catalog's rebuild, from orderedWords): what the exercises, drills and the
// lookup read. Its example sentences are not here: they stay in the set (SetWord.ex).
export interface Word {
  id: string; // the progress key "<set id>:<word id>"
  wid: string; // the word id in its set
  set: string;
  group: string;
  w: string;
  a: Article[];
  pl: string | null;
  fem: string | null;
  ru: string; // the gloss
  pos: string;
  f: number | null; // frequency, 0..1
  forms: string[];
  conj: Conj | null;
  vc: VowelChange | null;
  irr: Slot[]; // forms drillSlots: the persons asked in the sittings
  // A past card (DESIGN 16.1; null on every other word): its present card (`of` looked up in its set), its
  // Präteritum by person, the helper and the participle of its Perfekt, the wrong options of its levels 1 and 2.
  of: PresentOf | null;
  pret: Conj | null;
  aux: Aux | null;
  pp: string | null;
  wrong: PastWrong | null;
}
