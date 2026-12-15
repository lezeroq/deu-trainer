// Word sets (DESIGN section 10, docs/SET_FORMAT.md): checking and normalising a set file, the identity of a
// word, the learning order over the enabled sets and groups, the difference between two versions of a set and
// the address a set is fetched from. Pure: no DOM, no storage, no network.
//
// A problem found in a file is { code, ...details }; the app and tools/check_sets.mjs turn it into text with
// the "setErr.<code>" strings of src/i18n/, so this module holds no interface text.
import { ARTICLES, same } from "./exercises.ts";
import {
  exampleSlots,
  isAux,
  isFormsWord,
  isPast,
  marksOf,
  MIN_SLOTS,
  pastForms,
  pastSlotOf,
  pretVariants,
  SLOTS,
} from "./forms.ts";
import type { Article, Conj, Lang, PastWrong, Settings, SetFile, SetGroup, SetWord, Title } from "./types.ts";

// A problem or a warning: its code and the details its "setErr.<code>" string shows.
type Coded<C extends string, D extends object = Record<never, never>> = { code: C } & D;
// The row of a word in the file (1-based) and the word as written.
type WordAt = { n: number; word: string };
// What keeps a file from loading (the problems of checkSet and parseSet; "more": that many not shown).
export type Problem =
  | Coded<"tooBig", { mb: number }>
  | Coded<"json", { msg: string }>
  | Coded<"notObject">
  | Coded<"format", { value: string }>
  | Coded<"setId", { value: string }>
  | Coded<"title">
  | Coded<"groups">
  | Coded<"groupNotObject", { n: number }>
  | Coded<"groupId", { n: number; value: string }>
  | Coded<"groupDup", { n: number; id: string }>
  | Coded<"groupTitle", { n: number; id: string }>
  | Coded<"groupOrder", { n: number; id: string }>
  | Coded<"words">
  | Coded<"tooMany", { max: number; count: number }>
  | Coded<"wordNotObject", { n: number }>
  | Coded<"wordMissing", WordAt & { field: string }>
  | Coded<"wordField", WordAt & { field: string }>
  | Coded<"wordId", WordAt & { max: number }>
  | Coded<"wordDup", WordAt & { id: string }>
  | Coded<"wordGroup", WordAt & { group: string }>
  | Coded<"wordArticle", WordAt>
  | Coded<"wordExample", WordAt & { i: number }>
  | Coded<"wordConj", WordAt>
  | Coded<"wordConjSlot", WordAt & { slot: string }>
  | Coded<"wordOf", WordAt & { of: string }>
  | Coded<"wordPret", WordAt>
  | Coded<"wordAux", WordAt>
  | Coded<"wordWrong", WordAt>
  | Coded<"wordWrongRight", WordAt & { value: string }>
  | Coded<"more", { count: number }>;
// What the file loads with (WARNING_CODES).
export type Warning =
  | Coded<"unknownField", { field: string }>
  | Coded<"unknownGroupField", { n: number; field: string }>
  | Coded<"unknownWordField", { field: string }>
  | Coded<"conjExamples", WordAt & { count: number; total: number }>
  | Coded<"pastExamples", WordAt & { count: number; total: number }>;
// Every code a check reports: a key "setErr.<code>" of src/i18n/.
export type ProblemCode = (Problem | Warning)["code"];
// The result of the check: the normalised set, or null and the problems.
export interface SetCheck {
  set: SetFile | null;
  problems: Problem[];
  warnings: Warning[];
}
// A word in learning order (orderedWords).
export interface OrderedWord {
  uid: string;
  set: SetFile;
  word: SetWord;
  group: SetGroup;
}
// What diffSets counts.
export interface SetDiff {
  added: number;
  removed: number;
  changed: number;
  groupsAdded: number;
  groupsRemoved: number;
  other: boolean;
  same: boolean;
}
// diffSets' counts while it counts: `same` is set last.
type Counting = Omit<SetDiff, "same"> & { same?: boolean };
// The switches of sets and groups as setOn and groupOn read them (the app's settings, or a part of them).
type SetSwitches = Partial<Pick<Settings, "sets" | "groupsOff">> | null | undefined;

export const FORMAT = 1;
export const MAX_BYTES = 5 * 1024 * 1024;
export const MAX_WORDS = 20000;
export const MAX_WORD_ID = 80;
export const MAX_PROBLEMS = 20; // a broken file reports this many problems, then "and N more"
export const ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
export const DEFAULT_GROUP = "main";
export const DEFAULT_ORDER = 100;

const SET_KEYS = ["format", "id", "title", "groups", "words"];
const GROUP_KEYS = ["id", "title", "order"];
const WORD_KEYS = [
  ...["id", "group", "w", "ru", "pos", "a", "pl", "fem", "forms", "ex", "f", "conj"],
  ...["of", "pret", "aux", "pp", "wrong"], // a past card's (DESIGN 16.1)
];
// Codes of the warnings (the file loads; tools/check_sets.mjs prints them). Everything else is a problem.
export const WARNING_CODES: Warning["code"][] = [
  "unknownField",
  "unknownGroupField",
  "unknownWordField",
  "conjExamples",
  "pastExamples",
];
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
// Every mark of a sentence holds a word ("[[Tag]]": text that is not blank, without brackets), and no "[[" or "]]"
// is left outside the marks: "[[]]", "[[ ]]", a stray "[[" or "]]" and marks in the wrong order fail.
const marksOk = (s: string): boolean => {
  const rest = s.replace(/\[\[([^[\]]*)\]\]/g, (_, w: string) => (w.trim() ? "" : "[["));
  return !rest.includes("[[") && !rest.includes("]]");
};
const oneSpace = (s: string): string => s.trim().replace(/\s+/g, " ");

// The identity of a word in the app and in the stored progress: "<set id>:<word id>".
export const uidOf = (setId: string, wordId: string): string => `${setId}:${wordId}`;
export function splitUid(uid: string): { set: string; word: string } | null {
  const i = String(uid).indexOf(":");
  return i < 0 ? null : { set: uid.slice(0, i), word: uid.slice(i + 1) };
}
// A stored progress key: "<set id>:<word id>" with a valid set id and a word id the check would accept.
// `key` is untrusted (a backup's): a value that is no text gives no valid uid, since its parts fail ID_RE.
export const isUid = (key: unknown): boolean => {
  const p = splitUid(key as string);
  return !!p && ID_RE.test(p.set) && wordIdOk(p.word);
};
const wordIdOk = (id: unknown): id is string =>
  typeof id === "string" && id.length > 0 && id.length <= MAX_WORD_ID && !CONTROL.test(id);

// A title is a text or { ru, en, ... } of texts; returns the normalised value or null.
function title(v: unknown): Title | null {
  if (isText(v)) return v.trim();
  if (isObj(v)) {
    const out: Record<string, string> = {};
    for (const [k, s] of Object.entries(v)) if (isText(s)) out[k] = s.trim();
    return Object.keys(out).length ? out : null;
  }
  return null;
}

// The text of a title in a language: that language, else Russian, else English, else the first one.
export function titleText(v: Title | null | undefined, lang: Lang = "ru", fallback = ""): string {
  if (typeof v === "string") return v || fallback;
  if (isObj(v)) return v[lang] || v.ru || v.en || Object.values(v)[0] || fallback;
  return fallback;
}

/* ---------------- the check ---------------- */

// Parses the text of a set file and checks it. Returns { set, problems, warnings, file }: `set` is the
// normalised set when there are no problems, else null (a file is never loaded partly); `file` is the parsed
// JSON as it is (what the app stores).
export function parseSet(text: string): SetCheck & { file?: unknown } {
  const bytes = typeof text === "string" ? new TextEncoder().encode(text).length : 0;
  if (bytes > MAX_BYTES)
    return { set: null, problems: [{ code: "tooBig", mb: MAX_BYTES / 1024 / 1024 }], warnings: [] };
  let obj: unknown;
  try {
    obj = JSON.parse(text);
  } catch (e) {
    return { set: null, problems: [{ code: "json", msg: String((e as Error).message || e) }], warnings: [] };
  }
  return { ...checkSet(obj), file: obj };
}

// Checks a parsed set file and fills in the defaults of docs/SET_FORMAT.md.
// Normalised set: { format, id, title, groups: [{ id, title, order }], words: [{ id, group, w, ru, pos, a, pl,
// fem, forms, ex: [[german, russian | null]], f?, conj? }] } with every optional field present except f and conj
// (conj: { slot: form } in the order of forms.SLOTS, only on a forms word, DESIGN 11.1). A past card (`pos` "past",
// DESIGN 16.1) has no conj; it has of, pret (as conj), aux, pp and wrong instead, and its `of` names a forms word
// of the set.
// A bad value is named in its problem as String() writes it ("[object Object]" for an object), as the app shows it.
export function checkSet(obj: unknown): SetCheck {
  const problems: Problem[] = [];
  const warnings: Warning[] = [];
  let out: SetFile | null = null;
  const bad = (p: Problem) => problems.push(p);
  const done = () => {
    const shown = problems.slice(0, MAX_PROBLEMS);
    if (problems.length > MAX_PROBLEMS) shown.push({ code: "more", count: problems.length - MAX_PROBLEMS });
    return { set: problems.length ? null : out, problems: shown, warnings };
  };
  if (!isObj(obj)) {
    bad({ code: "notObject" });
    return done();
  }
  for (const k of Object.keys(obj)) if (!SET_KEYS.includes(k)) warnings.push({ code: "unknownField", field: k });
  if (obj.format !== FORMAT) bad({ code: "format", value: String(obj.format) });
  // eslint-disable-next-line @typescript-eslint/no-base-to-string
  if (typeof obj.id !== "string" || !ID_RE.test(obj.id)) bad({ code: "setId", value: String(obj.id ?? "") });
  const setTitle = title(obj.title);
  if (!setTitle) bad({ code: "title" });
  // id and title as found: when either is bad, a problem is noted and `out` is never returned
  out = { format: FORMAT, id: obj.id, title: setTitle, groups: [], words: [] } as SetFile;

  // groups
  if (obj.groups === undefined) out.groups.push({ id: DEFAULT_GROUP, title: setTitle as Title, order: DEFAULT_ORDER });
  else if (!Array.isArray(obj.groups) || !obj.groups.length) bad({ code: "groups" });
  else
    (obj.groups as unknown[]).forEach((g, i) => {
      const n = i + 1;
      if (!isObj(g)) return bad({ code: "groupNotObject", n });
      for (const k of Object.keys(g))
        if (!GROUP_KEYS.includes(k)) warnings.push({ code: "unknownGroupField", n, field: k });
      // eslint-disable-next-line @typescript-eslint/no-base-to-string
      if (typeof g.id !== "string" || !ID_RE.test(g.id)) return bad({ code: "groupId", n, value: String(g.id ?? "") });
      if (out.groups.some((x) => x.id === g.id)) return bad({ code: "groupDup", n, id: g.id });
      const gt = g.title === undefined ? g.id : title(g.title);
      if (!gt) bad({ code: "groupTitle", n, id: g.id });
      if (g.order !== undefined && !Number.isFinite(g.order)) bad({ code: "groupOrder", n, id: g.id });
      out.groups.push({ id: g.id, title: gt, order: g.order === undefined ? DEFAULT_ORDER : g.order } as SetGroup);
    });

  // words
  if (!Array.isArray(obj.words) || !obj.words.length) {
    bad({ code: "words" });
    return done();
  }
  if (obj.words.length > MAX_WORDS) {
    bad({ code: "tooMany", max: MAX_WORDS, count: obj.words.length });
    return done();
  }
  const seen = new Set<string>();
  const pastCards: { n: number; word: string; of: string }[] = [];
  const groupIds = new Set(out.groups.map((g) => g.id));
  const unknownFields = new Set<string>();
  (obj.words as unknown[]).forEach((x, i) => {
    const n = i + 1;
    if (!isObj(x)) return bad({ code: "wordNotObject", n });
    // eslint-disable-next-line @typescript-eslint/no-base-to-string
    const word = isText(x.w) ? x.w.trim() : String(x.w ?? "");
    const field = (f: string) => bad({ code: "wordField", n, word, field: f });
    for (const k of Object.keys(x)) if (!WORD_KEYS.includes(k)) unknownFields.add(k);
    if (!isText(x.w)) return bad({ code: "wordMissing", n, word, field: "w" });
    if (!isText(x.ru)) return bad({ code: "wordMissing", n, word, field: "ru" });
    let id = x.id === undefined ? word : x.id;
    // eslint-disable-next-line @typescript-eslint/no-base-to-string
    if (Number.isInteger(id)) id = String(id);
    if (!wordIdOk(id)) return bad({ code: "wordId", n, word, max: MAX_WORD_ID });
    if (seen.has(id)) return bad({ code: "wordDup", n, word, id });
    seen.add(id);
    // a text once the check below passes (with no valid groups the set is refused anyway)
    const group = (x.group === undefined ? out.groups[0]?.id : x.group) as string;
    if (out.groups.length && !groupIds.has(group)) return bad({ code: "wordGroup", n, word, group: String(group) });
    const w: SetWord = {
      id,
      group,
      w: word,
      ru: x.ru.trim(),
      pos: "other",
      a: [],
      pl: null,
      fem: null,
      forms: [],
      ex: [],
    };
    if (x.pos !== undefined) {
      if (!isText(x.pos)) return field("pos");
      w.pos = x.pos.trim();
    }
    if (x.a !== undefined && x.a !== null) {
      const a = typeof x.a === "string" ? [x.a] : x.a;
      if (!Array.isArray(a) || !a.every((v) => (ARTICLES as unknown[]).includes(v)))
        return bad({ code: "wordArticle", n, word });
      w.a = [...new Set(a as Article[])];
    }
    for (const k of ["pl", "fem"] as const) {
      if (x[k] === undefined || x[k] === null) continue;
      if (typeof x[k] !== "string") return field(k);
      w[k] = x[k].trim() || null;
    }
    if (x.forms !== undefined && x.forms !== null) {
      if (!Array.isArray(x.forms) || !x.forms.every((v) => typeof v === "string")) return field("forms");
      w.forms = [...new Set(x.forms.map((v) => v.trim()).filter(Boolean))];
    }
    if (x.ex !== undefined && x.ex !== null) {
      if (!Array.isArray(x.ex)) return field("ex");
      for (let j = 0; j < x.ex.length; j++) {
        // [german, russian?] once `ok` below holds; the shape is not trusted before it
        const e = (typeof x.ex[j] === "string" ? [x.ex[j]] : x.ex[j]) as [string, (string | null)?];
        const ok =
          Array.isArray(e) &&
          e.length >= 1 &&
          e.length <= 2 &&
          isText(e[0]) &&
          marksOk(e[0]) &&
          (e[1] === undefined || e[1] === null || typeof e[1] === "string");
        if (!ok) return bad({ code: "wordExample", n, word, i: j + 1 });
        w.ex.push([e[0].trim(), isText(e[1]) ? e[1].trim() : null]);
      }
    }
    if (x.f !== undefined) {
      if (!Number.isFinite(x.f) || (x.f as number) < 0 || (x.f as number) > 1) return field("f");
      w.f = x.f as number;
    }
    if (isPast(w)) {
      // a past card (DESIGN 16.1): its `conj`, if any, is ignored; `of` is checked once every word is read
      const fields = pastFields(x, word);
      if ("code" in fields) return bad({ ...fields, n, word });
      // `w` is the Präteritum of er as `pret` holds it, spaces collapsed (the head line shows it)
      Object.assign(w, fields, { w: fields.pret.er });
      pastCards.push({ n, word, of: fields.of });
      const odd = w.ex.filter((e) => {
        const marks = marksOf(e[0]);
        return marks.length && (marks.length > 2 || !pastSlotOf(marks.join(" "), w));
      }).length;
      if (odd) warnings.push({ code: "pastExamples", n, word, count: odd, total: w.ex.length });
    } else if (x.conj !== undefined && x.conj !== null) {
      const conj = slotForms(x.conj);
      if (conj === null) return bad({ code: "wordConj", n, word });
      if (typeof conj === "string") return bad({ code: "wordConjSlot", n, word, slot: conj });
      w.conj = conj;
      // examples whose marks spell no slot's form are only shown on the card, never asked (DESIGN 11.1)
      const odd = w.ex.filter((e) => marksOf(e[0]).length && !exampleSlots(e[0], conj).length).length;
      if (odd) warnings.push({ code: "conjExamples", n, word, count: odd, total: w.ex.length });
    }
    out.words.push(w);
  });
  // a past card's `of`: a verb with forms of this set, as the check accepted it
  const byId = new Map(out.words.map((w) => [w.id, w]));
  for (const p of pastCards) {
    const verb = byId.get(p.of);
    if (!verb || isPast(verb) || !isFormsWord(verb)) bad({ code: "wordOf", n: p.n, word: p.word, of: p.of });
  }
  for (const f of unknownFields) warnings.push({ code: "unknownWordField", field: f });
  return done();
}

// Forms by person as `conj` has them (DESIGN 11.1): { slot: form } in the order of SLOTS, at least MIN_SLOTS, each a
// text with single spaces. Returns them, the name of a key that is no slot, or null for anything else.
function slotForms(v: unknown): Conj | string | null {
  if (!isObj(v)) return null;
  const slot = Object.keys(v).find((k) => !(SLOTS as string[]).includes(k));
  if (slot !== undefined) return slot;
  const out: Conj = {};
  for (const s of SLOTS) {
    if (v[s] === undefined || v[s] === null) continue;
    if (!isText(v[s])) return null;
    out[s] = oneSpace(v[s]);
  }
  return Object.keys(out).length < MIN_SLOTS ? null : out;
}

// What a past card has besides a word's fields (DESIGN 16.1), or the problem of the first that is missing or wrong
// (without the word's row and text). `of` is not looked up here.
type PastProblem =
  | Coded<"wordMissing" | "wordField", { field: string }>
  | Coded<"wordPret" | "wordAux" | "wordWrong">
  | Coded<"wordWrongRight", { value: string }>;
function pastFields(
  x: Record<string, unknown>,
  word: string,
): Required<Pick<SetWord, "of" | "pret" | "aux" | "pp" | "wrong">> | PastProblem {
  const absent = (k: string) => x[k] === undefined || x[k] === null;
  for (const field of ["of", "pret", "aux", "pp", "wrong"]) if (absent(field)) return { code: "wordMissing", field };
  if (!isText(x.of)) return { code: "wordField", field: "of" };
  const pret = slotForms(x.pret);
  if (pret === null || typeof pret === "string" || !pret.er || pret.er !== oneSpace(word)) return { code: "wordPret" };
  if (!isAux(x.aux)) return { code: "wordAux" };
  if (!isText(x.pp)) return { code: "wordField", field: "pp" };
  const card = { w: word, pos: "past", pret, aux: x.aux, pp: x.pp.trim() };
  const wrong = isObj(x.wrong) ? x.wrong : {};
  const lists = {} as PastWrong;
  for (const k of ["pret", "perf"] as const) {
    const v = wrong[k];
    if (!Array.isArray(v) || !v.every((o) => typeof o === "string")) return { code: "wordWrong" };
    lists[k] = [...new Set(v.map(oneSpace).filter(Boolean))];
    if (!lists[k].length) return { code: "wordWrong" };
  }
  // the right forms: every slot's Präteritum (both du of hieß) and Perfekt
  const { perf } = pastForms(card);
  const right = [...SLOTS.flatMap((s) => pretVariants(card, s)), ...Object.values(perf)];
  for (const value of [...lists.pret, ...lists.perf])
    if (right.some((r) => same(r, value))) return { code: "wordWrongRight", value };
  return { of: x.of.trim(), pret, aux: x.aux, pp: card.pp, wrong: lists };
}

/* ---------------- learning order (DESIGN 10.5) ---------------- */

// The words of the given sets in learning order: by the order number of their group, then by their position
// in their set's file, then by the position of the set in the list. `enabled(setId, groupId)` leaves out what
// is switched off (default: everything).
// sets: normalised sets in list order. Returns [{ uid, set, word, group }].
export function orderedWords(
  sets: readonly SetFile[],
  enabled: (setId: string, groupId: string) => boolean = () => true,
): OrderedWord[] {
  const rows: (OrderedWord & { key: [number, number, number] })[] = [];
  sets.forEach((set, si) => {
    const groups = new Map(set.groups.map((g) => [g.id, g]));
    set.words.forEach((word, pos) => {
      const group = groups.get(word.group)!; // a checked set: every word is in one of its groups
      if (!enabled(set.id, word.group)) return;
      rows.push({ uid: uidOf(set.id, word.id), set, word, group, key: [group.order, pos, si] });
    });
  });
  rows.sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1] || a.key[2] - b.key[2]);
  return rows.map(({ uid, set, word, group }) => ({ uid, set, word, group }));
}

// Is a group of a set on? settings: { sets: { id: bool }, groupsOff: { "set:group": true } }; setDefault: the
// set's own default (built-in sets have one; an added set is on).
export function setOn(settings: SetSwitches, setId: string, setDefault = true): boolean {
  const v = settings?.sets?.[setId];
  return typeof v === "boolean" ? v : setDefault;
}
export const groupOn = (settings: SetSwitches, setId: string, groupId: string): boolean =>
  !settings?.groupsOff?.[uidOf(setId, groupId)];

/* ---------------- what changed (DESIGN 10.3) ---------------- */

// Compares two normalised versions of a set. Returns counts of words added, removed and changed (same id,
// other content), groups added and removed, and whether anything else (titles, group order) changed.
export function diffSets(before: SetFile | null | undefined, after: SetFile): SetDiff {
  const old = new Map((before?.words || []).map((w) => [w.id, JSON.stringify(w)]));
  const now = new Map(after.words.map((w) => [w.id, JSON.stringify(w)]));
  const r: Counting = { added: 0, removed: 0, changed: 0, groupsAdded: 0, groupsRemoved: 0, other: false };
  for (const [id, s] of now) {
    if (!old.has(id)) r.added++;
    else if (old.get(id) !== s) r.changed++;
  }
  for (const id of old.keys()) if (!now.has(id)) r.removed++;
  const og = new Map((before?.groups || []).map((g) => [g.id, JSON.stringify(g)]));
  const ng = new Map(after.groups.map((g) => [g.id, JSON.stringify(g)]));
  for (const [id, s] of ng) {
    if (!og.has(id)) r.groupsAdded++;
    else if (og.get(id) !== s) r.other = true;
  }
  for (const id of og.keys()) if (!ng.has(id)) r.groupsRemoved++;
  if (JSON.stringify(before?.title) !== JSON.stringify(after.title)) r.other = true;
  const wordOrder = (s: SetFile | null | undefined) => (s?.words || []).map((w) => w.id).join("\n");
  if (!r.added && !r.removed && wordOrder(before) !== wordOrder(after)) r.other = true;
  r.same = !r.added && !r.removed && !r.changed && !r.groupsAdded && !r.groupsRemoved && !r.other;
  return r as SetDiff;
}

/* ---------------- where a set comes from ---------------- */

// The address a set link is fetched from, or null if it is not a web address. Relative addresses
// ("sets/kurs.json") resolve against `base` (the page). A GitHub page of a file
// (github.com/<user>/<repo>/blob/<ref>/<path>) becomes its raw.githubusercontent.com address.
export function resolveSetUrl(input: string | null | undefined, base?: string | URL): string | null {
  let s = String(input ?? "").trim();
  if (!s) return null;
  if (/^(www\.)?(github\.com|raw\.githubusercontent\.com)\//i.test(s)) s = "https://" + s;
  let url;
  try {
    url = new URL(s, base);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase();
  if (host === "github.com" || host === "www.github.com") {
    const m = url.pathname.match(/^\/([^/]+)\/([^/]+)\/(?:blob|raw)\/(.+)$/);
    if (m) return `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}`;
  }
  url.hash = "";
  return url.href;
}

// "raw.githubusercontent.com", or the file name for a same-origin address: how a link is shown.
export function linkLabel(url: string, origin?: string | null): string {
  try {
    const u = new URL(url);
    if (origin && u.origin === origin) return u.pathname.split("/").filter(Boolean).slice(-2).join("/");
    return u.host;
  } catch {
    return String(url);
  }
}

// Sets the app offers by a fixed link (DESIGN 10.6): added and resynced like any set from a link, recognised by
// their id when they are already on the device from another source. The owner may change the branch in the URL.
// The owner's two sets, in this order: his A1 lessons (LESSONS.md) and the personal pronouns (PRONOUNS.md).
export const LESSONS_URL = "https://raw.githubusercontent.com/lezeroq/deu-trainer/main/sets/artsiom-a1-lessons.json";
export const PRONOUNS_URL = "https://raw.githubusercontent.com/lezeroq/deu-trainer/main/sets/pronomen.json";
export const PRESET_SETS: { id: string; url: string }[] = [
  { id: "artsiom-a1-lessons", url: LESSONS_URL },
  { id: "pronomen", url: PRONOUNS_URL },
];
export const presetUrl = (id: string | null | undefined): string | null =>
  PRESET_SETS.find((p) => p.id === id)?.url ?? null;
