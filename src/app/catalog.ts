// The catalog of sets and words: what app.js keeps in SETS, WORDS, BY_ID, IDX, EXAMPLES, EXAMPLES_RU, ORDER,
// ENABLED, LOOKUP and SAME_GLOSS, and the functions over them, each with the body of app.js's function of the same
// name. The fields change in place on the catalog object (`da1.setTranslations` replaces `translations`), so every
// function reads them from it. The list of sets is the catalog's own: it changes only through setList, putAdded and
// remove, which rebuild the words.
import type { SetFiles } from "../data/setFiles.ts";
import type { Stored } from "../data/store.ts";
import * as E from "../domain/engine.ts";
import type { Track } from "../domain/engine.ts";
import * as X from "../domain/exercises.ts";
import * as F from "../domain/forms.ts";
import * as SE from "../domain/sets.ts";
import type { Problem } from "../domain/sets.ts";
import type { AddedSet, SetFile, SetGroup, Title, Word } from "../domain/types.ts";
import type { Toast } from "./codes.ts";

// A built-in set (data/sets/index.json): `file` is its file name; `set` null until loaded; `loading` while it loads.
export interface BuiltinEntry {
  id: string;
  builtin: true;
  default: boolean;
  title: Title;
  count: number;
  file: string;
  set: SetFile | null;
  loading: Promise<void> | null;
}

// An added set: `rec` its IndexedDB record; `set` null and `problems` when its file no longer passes the check.
export interface AddedEntry {
  id: string;
  builtin: false;
  default: true;
  title: Title;
  set: SetFile | null;
  rec: AddedSet;
  problems: Problem[] | null;
}

// Every set in list order: the built-in ones, then the added ones in the order they were added.
export type SetEntry = BuiltinEntry | AddedEntry;

// An example sentence as a view carries it (Decision 12): its text, its index among the word's sentences and its
// translation, or null.
export interface Sentence {
  text: string;
  idx: number;
  ru: string | null;
}
// The key of a sentence's open translation in the hints (`state.hints`, a view's `hints`): the word's id and the
// sentence's index. The run, the word card and ui's sentences all build it here.
export const hintKey = (id: string, idx: number): string => `${id}:${idx}`;

// Words by state (countWords).
export interface Counts {
  fresh: number;
  learning: number;
  learned: number;
  mastered: number;
  total: number;
}

export interface Catalog {
  readonly sets: readonly SetEntry[];
  words: Word[]; // the words of every loaded set in learning order, switches ignored (distractors, synonyms)
  order: string[]; // learning order of the enabled words (DESIGN 10.5)
  enabledWords: Word[]; // the words of `order`
  enabled: ReadonlySet<string>; // the ids of `order`
  lookup: Map<string, string[]>; // written form -> word ids, for a word tapped in an example (DESIGN 11.4)
  examples: Record<string, string[]>; // id -> [sentence, ...]: words with sentences only
  translations: Record<string, (string | null)[]>; // id -> [ru | null, ...] aligned with examples; words with any
  allLoaded: boolean; // every built-in set loaded (the disabled ones load after the first screen)
  word(id: string): Word | undefined;
  mustWord(id: string): Word;
  mustIndex(id: string): number;
  setById(id: string): SetEntry | undefined;
  addedById(id: string): AddedEntry | undefined; // an added set of that id, not a built-in one
  setOn(entry: SetEntry): boolean;
  groupOn(setId: string, groupId: string): boolean;
  wordOn(w: Word): boolean;
  enabledSets(): SetEntry[];
  groupOf(w: Word): SetGroup | undefined;
  trackOf(id: string): Track;
  pastOf(id: string): Word | undefined; // the past card of a present card (DESIGN 16.4)
  translation(id: string, idx: number): string | null;
  countWords(words: readonly Word[]): Counts;
  setCounts(entry: SetEntry): Counts;
  nextDisabledSet(): { set: SetEntry; n: number } | null;
  addedRecords(): AddedSet[];
  formsOf(w: Word): string[];
  synonymsOf(w: Word): { w: string; forms: string[] }[];
  verbForms(w: Word): string[];
  verbParts(w: Word): string[];
  rebuild(): void;
  computeOrder(): void;
  setList(entries: SetEntry[]): void; // the start's list: the built-in sets, then the added ones; rebuilt
  putAdded(rec: AddedSet, set: SetFile): void; // an added set stored anew or for the first time (at the end); rebuilt
  remove(id: string): void; // a set deleted; rebuilt
  loadBuiltin(entry: BuiltinEntry): Promise<void>;
  loadAllBuiltins(): Promise<void>;
  switchSet(id: string, on: boolean): Promise<void>;
  switchGroup(key: string, on: boolean): void;
}

// The title of an added set's file as app.js's boot reads it (`rec.file?.title`): a text or texts by language as it
// is, anything else undefined (shown as the set's id either way).
export function fileTitle(file: unknown): Title | undefined {
  const title = (file as { title?: unknown } | null | undefined)?.title;
  return typeof title === "string" || (typeof title === "object" && title !== null) ? (title as Title) : undefined;
}

// `welcome`: the first-start window is open (DESIGN 10.6); the default built-in sets without a stored choice are off
// meanwhile, and nothing of that is stored.
export function createCatalog(c: {
  S: Stored;
  save: (...keys: (keyof Stored)[]) => void;
  setFiles: SetFiles;
  toast(t: Toast): void;
  welcome?(): boolean;
}): Catalog {
  const { S, save } = c;
  const byId = new Map<string, Word>(); // "<set>:<word>" -> word
  const pastBy = new Map<string, Word>(); // a present card's progress key -> its past card
  const idx = new Map<string, number>();
  const sameGloss = new Map<string, Word[]>(); // gloss -> words

  // The words app.js looks up without a check: an id from the engine, the order or a drill item.
  function mustWord(id: string): Word {
    const w = byId.get(id);
    if (!w) throw new Error(`unknown word ${id}`);
    return w;
  }
  function mustIndex(id: string): number {
    const i = idx.get(id);
    if (i === undefined) throw new Error(`unknown word ${id}`);
    return i;
  }

  let list: SetEntry[] = [];
  const setById = (id: string): SetEntry | undefined => list.find((x) => x.id === id);
  const addedById = (id: string): AddedEntry | undefined =>
    list.find((x): x is AddedEntry => !x.builtin && x.id === id);
  const setOn = (entry: SetEntry): boolean =>
    SE.setOn(S.settings, entry.id, entry.builtin ? entry.default && !c.welcome?.() : true);
  const groupOn = (setId: string, groupId: string): boolean => SE.groupOn(S.settings, setId, groupId);
  const wordOn = (w: Word): boolean => groupOn(w.set, w.group) && setOn(setById(w.set)!);
  const enabledSets = (): SetEntry[] => cat.sets.filter((x) => x.set && setOn(x));
  const groupOf = (w: Word): SetGroup | undefined => setById(w.set)?.set?.groups.find((g) => g.id === w.group);
  // The path of a word in the engine: a past card (`pos` "past", DESIGN 16) is "past" when some of its Präteritum
  // forms are irregular (they get the sittings), "pastRegular" when none is (16.2); a sentence card (`pos`
  // "sentence", DESIGN 15) is "sentence"; a word with `conj` is "forms" when some of its forms are irregular,
  // "formsRegular" when none is (DESIGN 11.2); every other word is "word". A sentence or past card has no conj.
  const trackOf = (id: string): Track => {
    const w = byId.get(id);
    if (w && F.isPast(w)) return w.irr.length ? "past" : "pastRegular";
    if (w && X.isSentence(w)) return "sentence";
    return !F.isFormsWord(w) ? "word" : w.irr.length ? "forms" : "formsRegular";
  };
  // app.js's ruOf: the translation of a word's sentence, or null.
  const translation = (id: string, i: number): string | null => (i >= 0 && cat.translations[id]?.[i]) || null;

  // Rebuilds the word tables from the loaded sets (after a set was loaded, added, updated or deleted).
  function rebuild(): void {
    const words: Word[] = [];
    byId.clear();
    idx.clear();
    sameGloss.clear();
    pastBy.clear();
    const examples: Record<string, string[]> = {};
    const translations: Record<string, (string | null)[]> = {};
    const links: { card: Word; of: string }[] = []; // past cards and the progress keys of their present cards
    for (const { uid, set, word: x } of SE.orderedWords(cat.sets.filter((e) => e.set).map((e) => e.set!))) {
      // a sentence card ignores a, pl, fem, forms, conj and ex (DESIGN 15.1); a past card a, pl, fem, forms and
      // conj, its forms derived from pret, aux and pp (DESIGN 16.1)
      const card = X.isSentence(x);
      const past = F.isPast(x) && !!x.pret;
      const plain = card || past;
      // app.js's keys in app.js's order (da1.byId shows the word as JSON), then a past card's
      const w: Word = {
        id: uid,
        wid: x.id,
        set: set.id,
        group: x.group,
        w: x.w,
        a: plain ? [] : x.a,
        pl: plain ? null : x.pl,
        fem: plain ? null : x.fem,
        ru: x.ru,
        pos: x.pos,
        f: x.f ?? null,
        forms: past ? F.pastWordForms(x) : card ? [] : x.forms,
        conj: plain ? null : (x.conj ?? null),
        vc: null,
        irr: [],
        of: null,
        pret: past ? x.pret! : null,
        aux: past ? (x.aux ?? null) : null,
        pp: past ? (x.pp ?? null) : null,
        wrong: past ? (x.wrong ?? null) : null,
      };
      w.vc = F.vowelChange(w); // a stem-vowel change of du and er as a rule (e → i …), or null
      w.irr = F.drillSlots(w); // the persons asked in the sittings (levels 1a, 4a)
      if (past && x.of) links.push({ card: w, of: SE.uidOf(set.id, x.of) });
      idx.set(uid, words.length);
      words.push(w);
      byId.set(uid, w);
      if (!sameGloss.has(w.ru)) sameGloss.set(w.ru, []);
      sameGloss.get(w.ru)!.push(w);
      if (x.ex.length && !card) {
        examples[uid] = x.ex.map((e) => e[0]);
        if (x.ex.some((e) => e[1])) translations[uid] = x.ex.map((e) => e[1]);
      }
    }
    // a past card's present card: `of` names a word of its set, maybe a later one (the set check made sure)
    for (const { card, of } of links) {
      const verb = byId.get(of);
      if (!verb) continue;
      card.of = { id: verb.id, w: verb.w, ru: verb.ru };
      if (!pastBy.has(verb.id)) pastBy.set(verb.id, card);
    }
    cat.words = words;
    cat.examples = examples;
    cat.translations = translations;
    cat.lookup = F.buildLookup(words.filter((w) => !X.isSentence(w))); // a sentence card is no tapped word's card
    computeOrder();
  }

  function computeOrder(): void {
    cat.enabledWords = cat.words.filter(wordOn);
    cat.order = cat.enabledWords.map((w) => w.id);
    cat.enabled = new Set(cat.order);
  }

  // The first set that is off and still has new words in its enabled groups (offered on the done screen).
  function nextDisabledSet(): { set: SetEntry; n: number } | null {
    for (const set of cat.sets) {
      if (!set.set || setOn(set)) continue;
      const n = cat.words.filter((w) => w.set === set.id && groupOn(w.set, w.group) && !S.learn.progress[w.id]).length;
      if (n) return { set, n };
    }
    return null;
  }

  // Words by state: of a set's enabled groups (home, statistics), or of any list of words (the Sets screen).
  function countWords(words: readonly Word[]): Counts {
    const r = { fresh: 0, learning: 0, learned: 0, mastered: 0, total: 0 };
    for (const w of words) {
      r.total++;
      const st = E.wordStatus(S.learn.progress[w.id]);
      if (st === "new") r.fresh++;
      else r[st]++;
    }
    return r;
  }
  const setCounts = (entry: SetEntry): Counts => countWords(cat.enabledWords.filter((w) => w.set === entry.id));

  // Loads a built-in set file through the same check as an added set.
  async function loadBuiltin(entry: BuiltinEntry): Promise<void> {
    if (entry.set) return;
    if (!entry.loading)
      entry.loading = c.setFiles.loadBuiltinSet(entry.id, entry.file).then((set) => {
        entry.set = set;
        entry.title = set.title;
      });
    try {
      await entry.loading;
    } finally {
      entry.loading = null;
    }
  }

  async function loadAllBuiltins(): Promise<void> {
    await Promise.all(cat.sets.filter((e): e is BuiltinEntry => e.builtin).map(loadBuiltin));
    cat.allLoaded = true;
  }

  const addedRecords = (): AddedSet[] =>
    cat.sets.filter((e): e is AddedEntry => !e.builtin && !!e.set).map((e) => e.rec);

  const formsOf = (w: Word): string[] => {
    const list = w.forms.slice();
    if (w.pl) list.push(...w.pl.split("/").map((p) => p.replace(/\s*\(.*\)\s*/g, "").trim()));
    return list;
  };
  const synonymsOf = (w: Word): { w: string; forms: string[] }[] =>
    (sameGloss.get(w.ru) || []).filter((o) => o.id !== w.id).map((o) => ({ w: o.w, forms: o.forms }));
  // What a typed form of a forms word may be mistaken for: every form of the verb (DESIGN 11.2). A past card and its
  // present card are one verb, so the other tense is the right word in the wrong form, never "another word" (DESIGN
  // 16.2): a past card takes its present card's forms, a present card its past card's Präteritum (both du spellings)
  // and participle, never a Perfekt, whose helper would count in a separable verb's gaps.
  const ownForms = (w: Word): string[] => [...F.conjSlots(w.conj).map((s) => w.conj![s]!), ...w.forms];
  const verbForms = (w: Word): string[] => {
    if (w.of) {
      const present = byId.get(w.of.id);
      return present ? [...ownForms(w), ...ownForms(present)] : ownForms(w);
    }
    const past = pastBy.get(w.id);
    if (!past) return ownForms(w);
    const pret = F.conjSlots(past.pret).flatMap((s) => F.pretVariants(past, s));
    return [...ownForms(w), ...pret, ...(past.pp ? [past.pp] : [])];
  };
  // The same for one gap of a separable form: every word of every form.
  const verbParts = (w: Word): string[] => [...new Set(verbForms(w).flatMap((f) => f.split(" ")))];

  function setList(entries: SetEntry[]): void {
    list = entries;
    rebuild();
  }
  function putAdded(rec: AddedSet, set: SetFile): void {
    const old = addedById(rec.id);
    const fresh = { set, rec, title: set.title, problems: null };
    if (old) Object.assign(old, fresh);
    else list = [...list, { id: rec.id, builtin: false, default: true, ...fresh }];
    rebuild();
  }
  function remove(id: string): void {
    list = list.filter((e) => e.id !== id);
    rebuild();
  }

  // Switches a set on or off; a built-in set that is not loaded yet is loaded first. The settings' `sets` is
  // replaced, never changed in place.
  async function switchSet(id: string, on: boolean): Promise<void> {
    S.settings.sets = { ...S.settings.sets, [id]: on };
    save("settings");
    const entry = setById(id);
    if (on && entry && !entry.set && entry.builtin) {
      try {
        await loadBuiltin(entry);
        rebuild();
      } catch {
        c.toast({ code: "error.load" });
      }
    }
    computeOrder();
  }

  function switchGroup(key: string, on: boolean): void {
    const off = { ...S.settings.groupsOff };
    if (on) delete off[key];
    else off[key] = true;
    if (Object.keys(off).length) S.settings.groupsOff = off;
    else delete S.settings.groupsOff;
    save("settings");
    computeOrder();
  }

  const cat: Catalog = {
    get sets() {
      return list;
    },
    words: [],
    order: [],
    enabledWords: [],
    enabled: new Set(),
    lookup: new Map(),
    examples: {},
    translations: {},
    allLoaded: false,
    word: (id) => byId.get(id),
    mustWord,
    mustIndex,
    setById,
    addedById,
    setOn,
    groupOn,
    wordOn,
    enabledSets,
    groupOf,
    trackOf,
    pastOf: (id) => pastBy.get(id),
    translation,
    countWords,
    setCounts,
    nextDisabledSet,
    addedRecords,
    formsOf,
    synonymsOf,
    verbForms,
    verbParts,
    rebuild,
    computeOrder,
    setList,
    putAdded,
    remove,
    loadBuiltin,
    loadAllBuiltins,
    switchSet,
    switchGroup,
  };
  return cat;
}
