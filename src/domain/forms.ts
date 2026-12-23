// Verbs with forms (DESIGN section 11): the present tense of a word by person ("slot", `conj` in a set file),
// the regular pattern and what differs from it (the table of forms), the slot of an example sentence, the
// options of the forms choice, which sentence step 7 shows, and the lookup of a word tapped in an example.
// Pure: no DOM, no storage; randomness comes from the `rng` passed in.
import { seeded } from "./engine.ts";
import type { Track } from "./engine.ts";
import { cardSentence, isSentence, judge, norm, parseSentence, same, shuffle, withArticle } from "./exercises.ts";
import type { SentencePart, Verdict, WordShape } from "./exercises.ts";
import type { Aux, Conj, PastWrong, Rng, Slot, VowelChange } from "./types.ts";

export type { Conj, Slot } from "./types.ts";

// What the functions of a verb read of a word: the app's Word, a set's word (`conj` absent on a word without
// forms), or the rows of the tools. A past card (DESIGN 16) is read by `pos` and `pret` (PastShape).
export type VerbShape = { w: string; conj?: Conj | null; pos?: string | null; pret?: Conj | null };
// What the functions of a past card read of a word (DESIGN 16.1): `pos` "past", the Präteritum by slot, the
// helper of the Perfekt and the Partizip II, as the set check keeps them.
export type PastShape = {
  w: string;
  pos?: string | null;
  pret?: Conj | null;
  aux?: string | null;
  pp?: string | null;
};
// The two tenses of a past card: Präteritum and Perfekt.
export type Tense = "pret" | "perf";
// A part of a form in the table of forms (formParts).
export type FormPart = { t: string; k?: "irr" | "end"; m?: undefined } | { t: string; k: "miss"; m: string };
// The regular present tense of an infinitive (regularForms).
export interface RegularForms {
  prefix: string;
  base: string;
  stem: string;
  forms: Record<Slot, string>;
  endings: Record<Slot, string>;
}
// A row of the table of forms (formsTable).
export interface FormsRow {
  slot: Slot;
  label: string;
  form: string;
  parts: FormPart[];
  irregular: boolean;
}
// A token of an example sentence (sentenceTokens): text between words, or a word.
export type SentenceToken =
  { text: string; part: number } | { word: string; mark: boolean; start: boolean; part: number };
// What lookupForms reads of a word, and buildLookup with its id.
export type LookupShape = {
  w: string;
  forms?: readonly string[] | null;
  conj?: Conj | null;
  pl?: string | null;
  pos?: string | null;
  pret?: Conj | null;
  pp?: string | null;
};

export const SLOTS: Slot[] = ["ich", "du", "er", "wir", "ihr"];
// How a slot is shown (German, the same in every interface language). "wir" stands for sie and Sie too.
export const SLOT_LABEL = { ich: "ich", du: "du", er: "er/sie/es", wir: "wir / sie / Sie", ihr: "ihr" };
export const MIN_SLOTS = 2;
export const MIN_OPTIONS = 3; // options of the forms choice

// The slots a word has, in the order of SLOTS.
export const conjSlots = (conj: Conj | null | undefined): Slot[] =>
  conj ? SLOTS.filter((s) => typeof conj[s] === "string" && conj[s]) : [];
// A forms word: one with `conj` (DESIGN 11.1: nothing else decides it).
export const isFormsWord = <T extends { conj?: Conj | null }>(w: T | null | undefined): w is T & { conj: Conj } =>
  !!w && !!w.conj && conjSlots(w.conj).length >= MIN_SLOTS;

// The distinct forms of a verb (as written in `conj`), in slot order.
export function distinctForms(conj: Conj | null | undefined): string[] {
  const out: string[] = [];
  for (const s of conjSlots(conj)) if (!out.some((f) => same(f, conj![s]))) out.push(conj![s]!);
  return out;
}

/* ---------------- the regular pattern (DESIGN 11.3) ---------------- */

const lastWord = (s: string): string => s.split(" ").at(-1)!;

// The separable prefix: the last word of the "ich" form (else of any form) when it has a space, else "".
export function separablePrefix(conj: Conj): string {
  const slots = conjSlots(conj);
  const form = slots.includes("ich") ? conj.ich! : conj[slots[0]!] || "";
  return form.includes(" ") ? lastWord(form) : "";
}

// An "-e-" between stem and ending (arbeit-e-t, öffn-e-t, rechn-e-t): t/d stems, and m/n after another consonant
// (not after l, r, h, m, n; "ch" counts as a consonant).
function needsE(stem: string): boolean {
  if (/[td]$/.test(stem)) return true;
  if (!/[mn]$/.test(stem)) return false;
  if (/ch[mn]$/.test(stem)) return true;
  const before = stem.at(-2) || "";
  return /\p{L}/u.test(before) && !/[aeiouäöüy]/i.test(before) && !/[lrhmn]/.test(before);
}

// The regular present tense of an infinitive: stem = infinitive without -en/-n (and without the separable
// prefix), endings e, st, t, (the infinitive), t; "-e-" after t/d stems, "-t" instead of "-st" after s/ß/z/x.
// Returns { prefix, base, stem, forms: { slot: form }, endings: { slot: ending } }; forms carry the prefix after
// a space, as in `conj`.
export function regularForms(infinitive: string, conj: Conj): RegularForms {
  const prefix = separablePrefix(conj);
  let base = String(infinitive).trim();
  if (prefix && base.toLowerCase().startsWith(prefix.toLowerCase()) && base.length > prefix.length)
    base = base.slice(prefix.length).trim();
  base = lastWord(base);
  const stem = base.endsWith("en") ? base.slice(0, -2) : base.endsWith("n") ? base.slice(0, -1) : base;
  const e = needsE(stem);
  const sibilant = /[sßzx]$/.test(stem);
  const endings: Record<Slot, string> = {
    ich: "e",
    du: e ? "est" : sibilant ? "t" : "st",
    er: e ? "et" : "t",
    wir: base.endsWith("en") ? "en" : "n",
    ihr: e ? "et" : "t",
  };
  const forms = {} as Record<Slot, string>;
  for (const s of SLOTS) {
    const core = s === "wir" ? base : stem + endings[s];
    forms[s] = prefix ? `${core} ${prefix}` : core;
  }
  return { prefix, base, stem, forms, endings };
}

// Other endings a real form may have in a slot, the regular one first (lädst for ladest, wird for werdet).
const VARIANTS = { ich: ["e"], du: ["est", "st", "t"], er: ["et", "t"], wir: ["en", "n"], ihr: ["et", "t"] };

function common(a: string, b: string): { pre: number; suf: number } {
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
  // a form that begins differently shares no single letter at its end by design (b-i-st, s-e-i): all of it differs
  if (pre === 0 && suf < 2) suf = 0;
  return { pre, suf };
}

// The parts of `real` against `regular`: the common beginning and end plain, what is between them "irr"
// (highlighted), or a "miss" marker where the regular form has letters the real one has not.
function diff(real: string, regular: string): { parts: FormPart[]; pre: number; suf: number; mid: string } {
  const { pre, suf } = common(real, regular);
  const mid = real.slice(pre, real.length - suf);
  const parts: FormPart[] = [];
  if (pre) parts.push({ t: real.slice(0, pre) });
  if (mid) parts.push({ t: mid, k: "irr" });
  else if (regular.length - suf > pre) parts.push({ t: "", k: "miss", m: regular.slice(pre, regular.length - suf) });
  if (suf) parts.push({ t: real.slice(real.length - suf) });
  return { parts, pre, suf, mid };
}

const merge = (parts: FormPart[]): FormPart[] => {
  const out: FormPart[] = [];
  for (const p of parts) {
    const last = out.at(-1);
    if (last && (last.k || "") === (p.k || "") && p.k !== "miss" && p.t) last.t += p.t;
    else if (p.t || p.k === "miss") out.push({ ...p });
  }
  return out;
};
// The regular ending a form lacks, as shown: without the linking "-e-" (er wird lacks "-t" of werd-e-t).
const lacked = (ending: string): string => (ending === "est" || ending === "et" ? ending.slice(1) : ending);
// A form without an ending: the ending goes into the "missing" mark at its end (one mark, letters joined).
const missing = (parts: FormPart[], letters: string): FormPart[] => {
  const last = parts.at(-1);
  if (last?.k === "miss") return [...parts.slice(0, -1), { ...last, m: last.m + letters }];
  return [...parts, { t: "", k: "miss", m: letters }];
};
// How much a reading of a form marks as irregular: highlighted letters, half a letter per gap.
const score = (parts: FormPart[]): number =>
  parts.reduce((n, p) => n + (p.k === "irr" ? [...p.t].length : p.k === "miss" ? 0.5 : 0), 0);

// One form split for the table: [{ t, k, m? }] with k undefined (plain), "end" (the ending, shown quietly),
// "irr" (differs from the regular pattern), "miss" (an empty part where the regular form has more letters: `m`,
// the letters it would have, drawn struck through above the word: ha(b)st, kann(e), wird(t)).
// Several readings are tried (stem + some ending, the form without an ending against the regular stem or the
// whole regular form); the one that marks the least wins, the regular ending first on a tie.
export function formParts(real: string, slot: Slot, reg: RegularForms): FormPart[] {
  const sep = reg.prefix ? " " + reg.prefix : "";
  let core = real;
  let tail = "";
  if (sep && real.endsWith(sep) && real.length > sep.length) {
    core = real.slice(0, -sep.length);
    tail = sep;
  }
  const regular = reg.forms[slot].slice(0, reg.forms[slot].length - sep.length);
  const ending = reg.endings[slot];
  const stem = regular.slice(0, regular.length - ending.length);
  const readings: FormPart[][] = [];
  for (const v of [ending, ...VARIANTS[slot].filter((x) => x !== ending)]) {
    if (!core.endsWith(v) || core.length <= v.length) continue;
    const coreStem = core.slice(0, -v.length);
    const parts = diff(coreStem, stem).parts;
    if (coreStem === stem && v !== ending) {
      // the stem is regular, the ending is not: a shorter one (lädst) is a gap, a longer one highlighted
      if (v.length < ending.length) parts.push({ t: "", k: "miss", m: ending.slice(0, ending.length - v.length) });
      parts.push({ t: v, k: v.length < ending.length ? "end" : "irr" });
    } else parts.push({ t: v, k: "end" });
    readings.push(parts);
  }
  // no ending: against the regular stem (k-a-nn_ for könn-e), or against the whole regular form (möchte_); not
  // for a form that begins otherwise and has an ending (b-ist is bi-st, not "seist" with a b)
  const whole = diff(core, regular);
  if (!readings.length || whole.pre > 0) {
    if (core !== regular) readings.push(missing(diff(core, stem).parts, lacked(ending)));
    readings.push(
      whole.mid && whole.pre > 0 && core.length < regular.length ? missing(whole.parts, lacked(ending)) : whole.parts,
    );
  }
  let parts = readings[0]!;
  for (const r of readings) if (score(r) < score(parts)) parts = r;
  if (tail) parts = [...parts, { t: tail }];
  return merge(parts);
}

const differs = (parts: FormPart[]): boolean => parts.some((p) => p.k === "irr" || p.k === "miss");

// The table of forms of a word: { rows: [{ slot, label, form, parts, irregular }], regular, plain } (regular: no
// form differs from the pattern; plain: every form does, as in sein, so there is no rule to compare with and the
// table shows the forms without endings or highlights).
export function formsTable(word: { w: string; conj: Conj }): { rows: FormsRow[]; regular: boolean; plain: boolean } {
  const conj = word.conj;
  const reg = regularForms(word.w, conj);
  const rows = conjSlots(conj).map((slot) => {
    const form = conj[slot]!;
    const parts = formParts(form, slot, reg);
    return { slot, label: SLOT_LABEL[slot], form, parts, irregular: differs(parts) };
  });
  return { rows, regular: rows.every((r) => !r.irregular), plain: rows.every((r) => r.irregular) };
}

// A verb with forms none of which differs from the regular pattern (kommen, arbeiten, aufstehen): it shows no
// table of forms, only a quiet "regular" marker after the infinitive (DESIGN 11.3).
export const isRegularVerb = (word: VerbShape | null | undefined): boolean =>
  isFormsWord(word) && irregularSlots(word).length === 0;

// The irregular slots of a verb: those whose form differs from the regular pattern (DESIGN 11.2: only they get
// the forms choice and the forms typing). [] for a regular verb.
export const irregularSlots = (word: VerbShape | null | undefined): Slot[] =>
  isFormsWord(word)
    ? formsTable(word)
        .rows.filter((r) => r.irregular)
        .map((r) => r.slot)
    : [];

/* ---------------- verbs that change their stem vowel (DESIGN 11.3) ---------------- */

// The stem-vowel change of du and er as a rule: e → i, e → ie, a → ä, au → äu, in the last vowel (or "au") of
// the base verb's stem; ich, wir, ihr regular, the endings regular (-t after s/ß/z/x, the "-e-" after t/d).
const VOWEL_RULES: [string, string][] = [
  ["au", "äu"],
  ["a", "ä"],
  ["e", "ie"],
  ["e", "i"],
];
const LAST_VOWEL = /(au|äu|ei|ai|eu|ie|[aeiouäöüy])(?=[^aeiouäöüy]*$)/;

// Letters to add, drop or change to turn one text into another (Levenshtein distance).
function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++)
      row[j] = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length]!;
}

const coreOf = (form: string, prefix: string): string =>
  prefix && form.endsWith(" " + prefix) ? form.slice(0, -prefix.length - 1) : form;
const duEnding = (stem: string): string => (needsE(stem) ? "est" : /[sßzx]$/.test(stem) ? "t" : "st");
const erEnding = (stem: string): string => (needsE(stem) ? "et" : "t");

// A verb whose du and er change the stem vowel by one of the four rules, ich, wir and ihr regular. Returns
// null, or { pattern: "e → i", from, to, deviates, drill, rows }:
//   deviates  a form differs from the rule applied to the changed stem by one letter more (n-imm-st for
//             n-ihm-st, läd-t for läd-et); a bigger difference (wird for wird-et) is no vowel change
//   drill     the persons asked on levels 1a and 4a: du, and er only when it does not follow from the du form
//             by the regular endings (lädt from lädst)
//   rows      the persons the table shows: du and er for a deviating verb, none otherwise (a tag instead)
export function vowelChange(word: VerbShape | null | undefined): VowelChange | null {
  if (!isFormsWord(word)) return null;
  const conj = word.conj;
  if (!conj.du || !conj.er) return null;
  const table = formsTable(word);
  const irregular = new Set(table.rows.filter((r) => r.irregular).map((r) => r.slot));
  if (!irregular.has("du") || !irregular.has("er")) return null;
  if ((["ich", "wir", "ihr"] as const).some((s) => irregular.has(s))) return null;
  const reg = regularForms(word.w, conj);
  const m = reg.stem.match(LAST_VOWEL);
  if (!m) return null;
  const du = coreOf(conj.du, reg.prefix);
  const er = coreOf(conj.er, reg.prefix);
  for (const [from, to] of VOWEL_RULES) {
    if (m[1] !== from) continue;
    const before = reg.stem.slice(0, m.index);
    const changed = before + to + reg.stem.slice(m.index! + from.length);
    if (!du.startsWith(before + to) || !er.startsWith(before + to)) continue;
    const want = { du: changed + duEnding(changed), er: changed + erEnding(changed) };
    const off = { du: distance(du, want.du), er: distance(er, want.er) };
    if (off.du > 1 || off.er > 1) continue;
    // er as the regular endings make it from the du form
    const ending = [duEnding(changed), "st", "t"].find((e) => du.endsWith(e) && du.length > e.length) ?? "";
    const duStem = du.slice(0, du.length - ending.length);
    const erFromDu = duStem + erEnding(duStem);
    const deviates = off.du + off.er > 0;
    return {
      pattern: `${from} → ${to}`,
      from,
      to,
      deviates,
      drill: erFromDu === er ? ["du"] : ["du", "er"],
      rows: deviates ? ["du", "er"] : [],
    };
  }
  return null;
}

// The persons asked on levels 1a and 4a (DESIGN 11.2): the drill of a vowel-change verb, else every irregular
// person. [] for a regular verb (it skips those levels). A past card's are its irregular Präteritum slots (16.2).
export const drillSlots = (word: VerbShape | null | undefined): Slot[] =>
  isPast(word) ? pretIrregularSlots(word) : (vowelChange(word)?.drill ?? irregularSlots(word));

// The path a word follows in the engine (engine TRACKS), from the word alone: a past card (DESIGN 16) is "past" when
// some of its Präteritum persons are irregular (they get the sittings), else "pastRegular"; a sentence card (15)
// "sentence"; a word with `conj` (11.2) "forms" when it has persons to drill, else "formsRegular"; any other word
// "word". The app (catalog.trackOf), the simulator and the tests all ask this.
export function trackOfWord(w: VerbShape | null | undefined): Track {
  if (isPast(w)) return drillSlots(w).length ? "past" : "pastRegular";
  if (w && isSentence(w)) return "sentence";
  return !isFormsWord(w) ? "word" : drillSlots(w).length ? "forms" : "formsRegular";
}

/* ---------------- past cards (DESIGN 16) ---------------- */

// A past card: a word with `pos` "past" (DESIGN 16.1: nothing else decides it).
export const isPast = <T extends { pos?: string | null }>(w: T | null | undefined): w is T & { pos: "past" } =>
  !!w && w.pos === "past";

// The helpers of the Perfekt, the present by slot.
export const AUX: Record<Aux, Record<Slot, string>> = {
  haben: { ich: "habe", du: "hast", er: "hat", wir: "haben", ihr: "habt" },
  sein: { ich: "bin", du: "bist", er: "ist", wir: "sind", ihr: "seid" },
};
export const isAux = (v: unknown): v is Aux => v === "haben" || v === "sein";

// The Perfekt of a slot: the present of the helper plus the Partizip II (`ist gekommen`); "" for another helper or a
// blank participle.
export const perfektOf = (aux: string, pp: string, slot: Slot): string =>
  isAux(aux) && pp.trim() ? `${AUX[aux][slot]} ${pp.trim()}` : "";

// A form split into its verb part and a separable prefix (the last word after a space): "kam an" -> kam, an.
const splitPrefix = (form: string): { core: string; prefix: string } => {
  const t = form.trim().replace(/\s+/g, " ");
  const i = t.lastIndexOf(" ");
  return i < 0 ? { core: t, prefix: "" } : { core: t.slice(0, i), prefix: t.slice(i + 1) };
};

// The regular Präteritum endings after the er form (DESIGN 16.3): a weak verb (`er` ends in -te) adds st, n, t; a
// strong one st, en, t, with -est after s/ß/z (du hießest), -et after t/d (ihr fandet) and -n for wir after an -e
// (wurden, schrien). ich and er add nothing.
function pretEndings(core: string): Record<Slot, string> {
  if (core.endsWith("te")) return { ich: "", du: "st", er: "", wir: "n", ihr: "t" };
  return {
    ich: "",
    du: /[sßz]$/.test(core) ? "est" : "st",
    er: "",
    wir: core.endsWith("e") ? "n" : "en",
    ihr: /[td]$/.test(core) ? "et" : "t",
  };
}

// The regular Präteritum of every slot from the er form (DESIGN 16.3); a separable prefix stays last (kamst an).
export function regularPret(er: string): Record<Slot, string> {
  const { core, prefix } = splitPrefix(er);
  const endings = pretEndings(core);
  const out = {} as Record<Slot, string>;
  for (const s of SLOTS) out[s] = prefix ? `${core}${endings[s]} ${prefix}` : core + endings[s];
  return out;
}

// The regular du form without the -e- after s/ß/z (hießt), which is accepted as well (DESIGN 16.3); null when the
// verb has no such second form.
function pretShortDu(er: string): string | null {
  const { core, prefix } = splitPrefix(er);
  if (pretEndings(core).du !== "est") return null;
  return prefix ? `${core}t ${prefix}` : `${core}t`;
}

// The Präteritum and Perfekt of a past card by slot (the slots of `pret`); the Perfekt is derived, never stored.
export function pastForms(word: PastShape): { pret: Conj; perf: Conj } {
  const pret: Conj = {};
  const perf: Conj = {};
  for (const s of conjSlots(word.pret)) {
    pret[s] = word.pret![s]!;
    const p = perfektOf(word.aux || "", word.pp || "", s);
    if (p) perf[s] = p;
  }
  return { pret, perf };
}

// Is `form` the regular Präteritum of `slot` after the er form `er` (DESIGN 16.3; du hießest and hießt both)?
const pretRegular = (er: string, slot: Slot, form: string): boolean =>
  !!er && (same(form, regularPret(er)[slot]) || (slot === "du" && same(form, pretShortDu(er))));

// The spellings of a slot's Präteritum that are right: the form as written, and for a regular du after s/ß/z the
// other of hießest and hießt.
export function pretVariants(word: PastShape, slot: Slot): string[] {
  const form = word.pret?.[slot];
  if (!form) return [];
  const er = word.pret?.er || "";
  const short = pretShortDu(er);
  if (slot !== "du" || short === null || !pretRegular(er, slot, form)) return [form];
  return [form, same(form, short) ? regularPret(er).du : short];
}

// The head line of a past card (DESIGN 16.4): the Präteritum and the Perfekt of er, "kam · ist gekommen".
export const pastHead = (word: PastShape, sep = " · "): string =>
  [word.pret?.er || word.w, perfektOf(word.aux || "", word.pp || "", "er")].filter(Boolean).join(sep);

// What the head line of a word shows: a past card's two forms (pastHead), any other word with its article. `sep`
// parts a past card's two forms (", " where they are spoken).
export const headOf = (word: WordShape & PastShape, sep = " · "): string =>
  isPast(word) ? pastHead(word, sep) : withArticle(word);

// The right answer of a past card's levels 1–4 (DESIGN 16.2): the Präteritum of er, or the Perfekt of er.
export const pastRight = (word: PastShape, tense: Tense): string =>
  tense === "pret" ? word.pret?.er || word.w : perfektOf(word.aux || "", word.pp || "", "er");

// Levels 1 and 2 of a past card (DESIGN 16.2): the right form of er (pastRight) and one of `wrong` of the tense,
// shuffled; `right` the index of the right one.
export function pastChoice(
  word: PastShape & { wrong?: PastWrong | null },
  tense: Tense,
  rng: Rng,
): { options: string[]; right: number } {
  const right = pastRight(word, tense);
  const wrong = (word.wrong?.[tense] || []).filter((o) => !same(o, right));
  const options = wrong.length ? [right, wrong[Math.floor(rng() * wrong.length)]!] : [right];
  const shuffled = shuffle(options, rng);
  return { options: shuffled, right: shuffled.indexOf(right) };
}

// Every form of a past card (DESIGN 16.1): its Präteritum with both spellings of a du after s/ß/z, its Perfekt and
// the participle alone. What a typed answer may be mistaken for ("right word, wrong form").
export function pastWordForms(word: PastShape): string[] {
  const out: string[] = [];
  const add = (f: string | null | undefined): void => {
    if (f && !out.some((x) => same(x, f))) out.push(f);
  };
  const { pret, perf } = pastForms(word);
  for (const s of conjSlots(pret)) pretVariants(word, s).forEach(add);
  for (const s of conjSlots(perf)) add(perf[s]);
  add(word.pp?.trim());
  return out;
}

// A typed form judged against its right spellings (`right`: a Präteritum's variants, pretVariants), as typed answers
// are (case, ä/ae, ß/ss): "ok", "form" (another of `forms`, the word's forms), "wrong" or "empty".
export function judgeForm(
  typed: string | null | undefined,
  right: readonly string[],
  forms: readonly string[],
): Verdict {
  if (!norm(typed)) return "empty";
  if (right.some((r) => same(typed, r))) return "ok";
  return forms.some((f) => same(typed, f)) ? "form" : "wrong";
}

// A word whose typed forms are judged: a verb with forms or a past card (`pos` read by judge and isPast).
type Judged = PastShape & { pos: string; conj?: Conj | null };

// The right spellings of a slot's form: a past card's Präteritum either way where it has two (hießest, hießt; DESIGN
// 16.3), the ich form of a verb on -eln or -ern with and without the -e- of its stem (11.2), any other form as it is.
export function slotSpellings(word: PastShape & { conj?: Conj | null }, slot: Slot, target: string): string[] {
  if (isPast(word)) return pretVariants(word, slot);
  const ich = word.conj?.ich;
  if (slot !== "ich" || !ich || !/[^e]e[lr]n$/.test(word.w)) return [target];
  const { prefix, stem, forms } = regularForms(word.w, word.conj!);
  const short = `${stem.slice(0, -2)}${stem.at(-1)}e ${prefix}`.trim();
  if (same(ich, short)) return [target, forms.ich];
  return same(ich, forms.ich) ? [target, short] : [target];
}

// A typed form of a sitting (DESIGN 11.2, 16.2), `target` the slot's form, `forms` the verb's forms: right in any
// spelling of its slot. Another form of the verb is "form".
export function judgeSlot(
  typed: string,
  q: { word: Judged; slot: Slot; target: string; forms: readonly string[] },
): Verdict {
  const right = slotSpellings(q.word, q.slot, q.target);
  if (isPast(q.word) || right.some((f) => same(typed, f))) return judgeForm(typed, right, q.forms);
  return judge(typed, { target: q.target, word: q.word, forms: q.forms });
}

// The gaps of step 7's sentence typed (DESIGN 11.2, 16.2; two for a separable verb or a Perfekt), each against its
// form. A Präteritum (`pret`) or a present form is also right in any spelling of its slot with the gaps read together.
// `ofThisVerb`: a gap holds this verb's form (right or another); `wrongForm`: a wrong answer with another form of the
// verb.
export function judgeGaps(
  values: readonly string[],
  q: { word: Judged; slot: Slot; targets: readonly string[]; target: string; pret: boolean; forms: readonly string[] },
): { ok: boolean; ofThisVerb: boolean; wrongForm: boolean } {
  const verdicts = values.map((v, i) => judge(v, { target: q.targets[i]!, word: q.word, forms: q.forms }));
  const ok =
    verdicts.every((v) => v === "ok") ||
    ((q.pret || !isPast(q.word)) && slotSpellings(q.word, q.slot, q.target).some((f) => same(values.join(" "), f)));
  return {
    ok,
    ofThisVerb: verdicts.some((v) => v === "ok" || v === "form"),
    wrongForm: !ok && verdicts.some((v) => v === "form"),
  };
}

// The sentence a card shows, as an index of `sentences` (-1: none). A past card's first sentence of `tense` (DESIGN
// 16.2); any other word's card sentence (exercises.cardSentence) with no tense or the Präteritum, none for the Perfekt.
export function cardSentenceIndex(
  sentences: readonly string[] | null | undefined,
  word: PastShape | null | undefined,
  tense: Tense | null,
): number {
  if (tense && word && isPast(word)) return pastCardSentences(sentences, word)[tense];
  if (tense === "perf") return -1;
  const text = cardSentence(sentences);
  return text ? sentences!.indexOf(text) : -1;
}

// The first Präteritum and the first Perfekt sentence of a past card (DESIGN 16.2: its card shows one of each), as
// indexes of `sentences`; -1 for a tense without one.
export function pastCardSentences(
  sentences: readonly string[] | null | undefined,
  word: PastShape,
): Record<Tense, number> {
  const out: Record<Tense, number> = { pret: -1, perf: -1 };
  (sentences || []).forEach((s, i) => {
    const marks = marksOf(s);
    const key = marks.length && marks.length <= 2 ? pastSlotOf(marks.join(" "), word) : null;
    if (key && out[key.tense] < 0) out[key.tense] = i;
  });
  return out;
}

// The table of a past card's Präteritum (DESIGN 16.3), as formsTable's for the present: a regular form split into
// its stem (the er form) and its ending, an irregular one marked where it differs from the regular pattern. The
// du form is shown as written (hießest or hießt), both regular.
export function pretTable(word: PastShape): { rows: FormsRow[]; regular: boolean; plain: boolean } {
  const pret = word.pret || {};
  const er = pret.er || "";
  const regular = regularPret(er);
  const { core } = splitPrefix(er);
  const rows = conjSlots(pret).map((slot) => {
    const form = pret[slot]!;
    const real = splitPrefix(form);
    const tail = real.prefix ? [{ t: " " + real.prefix }] : [];
    const ok = pretRegular(er, slot, form);
    let parts: FormPart[];
    if (ok && real.core.startsWith(core)) {
      const ending = real.core.slice(core.length);
      parts = [{ t: core }, ...(ending ? [{ t: ending, k: "end" as const }] : [])];
    } else parts = diff(real.core, splitPrefix(regular[slot]).core).parts;
    return { slot, label: SLOT_LABEL[slot], form, parts: merge([...parts, ...tail]), irregular: !ok };
  });
  return { rows, regular: rows.every((r) => !r.irregular), plain: rows.every((r) => r.irregular) };
}

// The irregular Präteritum slots of a past card: those whose form differs from the regular pattern (DESIGN 16.3;
// they get the sittings of 16.2). [] for a card without one, or for a word that is no past card.
export const pretIrregularSlots = (word: PastShape | null | undefined): Slot[] =>
  isPast(word) && word.pret?.er
    ? pretTable(word)
        .rows.filter((r) => r.irregular)
        .map((r) => r.slot)
    : [];

// The forms of a past card by key, in the order step 7 walks them (pickPastSentence): Präteritum and Perfekt take
// turns while the person moves on, so any run of right answers alternates the tenses and walks the persons.
export type PastKey = `${Tense} ${Slot}`;
export const PAST_KEYS: PastKey[] = [
  "pret ich",
  "perf du",
  "pret er",
  "perf wir",
  "pret ihr",
  "perf ich",
  "pret du",
  "perf er",
  "pret wir",
  "perf ihr",
];
const keyOf = (k: PastKey): { tense: Tense; slot: Slot } => {
  const [tense, slot] = k.split(" ") as [Tense, Slot];
  return { tense, slot };
};
function pastTable(word: PastShape | null | undefined): Keyed<PastKey> {
  const forms: Partial<Record<PastKey, string>> = {};
  if (isPast(word)) {
    const { pret, perf } = pastForms(word);
    for (const s of SLOTS) {
      if (pret[s]) forms[`pret ${s}`] = pret[s];
      if (perf[s]) forms[`perf ${s}`] = perf[s];
    }
  }
  return { keys: PAST_KEYS, forms };
}

// The tense and slot whose form the marks of a sentence spell, joined by a space (`kam`, `Bist gekommen`), in any
// case; a form two slots share (kam: ich, er) gives the first. null when they spell none (DESIGN 16.1).
export function pastSlotOf(marks: string, word: PastShape | null | undefined): { tense: Tense; slot: Slot } | null {
  if (!isPast(word)) return null;
  const { pret, perf } = pastForms(word);
  for (const [tense, table] of [
    ["pret", pret],
    ["perf", perf],
  ] as const)
    for (const s of conjSlots(table)) if (same(marks, table[s])) return { tense, slot: s };
  return null;
}

/* ---------------- the forms choice ---------------- */

// Options of the forms choice: the distinct forms of the verb, plus the infinitive when it is not among them,
// shuffled; at least MIN_OPTIONS (filled up with the word's other forms, then the regular forms).
export function formOptions(word: { w: string; conj: Conj; forms?: readonly string[] | null }, rng: Rng): string[] {
  const out = distinctForms(word.conj);
  const add = (f: string): void => {
    if (f && !out.some((x) => same(x, f))) out.push(f);
  };
  add(word.w);
  const more = [...(word.forms || []), ...Object.values(regularForms(word.w, word.conj).forms)];
  for (const f of more) {
    if (out.length >= MIN_OPTIONS) break;
    add(f);
  }
  return shuffle(out, rng);
}

// Options of a past card's forms choice (DESIGN 16.2, level 1a): the distinct Präteritum forms, shuffled; at least
// MIN_OPTIONS, filled up with the wrong options of its Präteritum. Never the regular form of an irregular slot: that
// may be right German too (du fandst for fandest).
export function pastFormOptions(word: PastShape & { wrong?: PastWrong | null }, rng: Rng): string[] {
  const out = distinctForms(word.pret);
  for (const f of word.wrong?.pret || []) {
    if (out.length >= MIN_OPTIONS) break;
    if (!out.some((x) => same(x, f))) out.push(f);
  }
  return shuffle(out, rng);
}

/* ---------------- example sentences of a forms word ---------------- */

export const marksOf = (sentence: string): string[] =>
  parseSentence(sentence)
    .filter((p): p is Extract<SentencePart, { mark: string }> => p.mark !== undefined)
    .map((p) => p.mark);

// A table of forms by key, with the keys in the order step 7 walks them: a verb's present by slot (SLOTS), or a
// past card's Präteritum and Perfekt by tense and slot (PAST_KEYS).
type Keyed<K extends string> = { keys: readonly K[]; forms: Partial<Record<K, string>> };
const keysIn = <K extends string>(t: Keyed<K>): K[] =>
  t.keys.filter((k) => typeof t.forms[k] === "string" && t.forms[k]);
const present = (conj: Conj | null | undefined): Keyed<Slot> => ({ keys: SLOTS, forms: conj || {} });

// The keys whose form the marks of a sentence spell (joined by a space), any case; [] when none or more than two
// marks.
function keyedSlots<K extends string>(sentence: string, t: Keyed<K>): K[] {
  const marks = marksOf(sentence);
  if (!marks.length || marks.length > 2) return [];
  const text = marks.join(" ");
  return keysIn(t).filter((k) => same(text, t.forms[k]));
}

// The slots whose form the marks of a sentence spell (joined by a space); [] when none (an infinitive after a
// modal verb, say): such a sentence is only shown, never asked.
export const exampleSlots = (sentence: string, conj: Conj | null | undefined): Slot[] =>
  keyedSlots(sentence, present(conj));

// A small stable number for a text (FNV-1a), so the rotation of a word does not start with "ich" every time.
export function hashSeed(text: string): number {
  let h = 0x811c9dc5;
  for (const c of String(text)) {
    h ^= c.codePointAt(0)!;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

// The sentences step 7 can ask, by key (keyedSlots): { slots: [key, ...] (those with a sentence, rotated by the
// seed), bySlot: { key: [sentence index, ...] (in an order shuffled by the seed) } }. A sentence whose form two
// keys share (steht: er, ihr) goes to the one with fewer sentences, so every key that has a sentence keeps one.
function keyedSentences<K extends string>(
  sentences: readonly string[] | null | undefined,
  t: Keyed<K>,
  seed: number,
): { slots: K[]; bySlot: Partial<Record<K, number[]>> } {
  const rng = seeded(seed);
  const found = (sentences || []).map((s, i) => ({ i, slots: keyedSlots(s, t) })).filter((x) => x.slots.length);
  // only the keys of the table are keys here, and only they are read below
  const bySlot = Object.fromEntries(keysIn(t).map((s) => [s, [] as number[]])) as Record<K, number[]>;
  for (const x of found) if (x.slots.length === 1) bySlot[x.slots[0]!].push(x.i);
  for (const x of found)
    if (x.slots.length > 1) {
      const to = x.slots.reduce((a, b) => (bySlot[b].length < bySlot[a].length ? b : a));
      bySlot[to].push(x.i);
    }
  const order = keysIn(t).filter((s) => bySlot[s].length);
  const k = order.length ? seed % order.length : 0;
  const slots = order.slice(k).concat(order.slice(0, k));
  for (const s of slots) bySlot[s] = shuffle(bySlot[s], rng);
  return { slots, bySlot };
}

// What step 7 is told of the word's answers so far (pickFormSentence).
export type PickOptions = { right?: number; mistakes?: number; seed?: number; avoid?: number };

// Which sentence step 7 shows. `right` counts the word's right answers (it grows by one with every right
// answer), `mistakes` its wrong answers at the step. The key moves on with every right answer, so any run of
// as many right answers as there are keys covers each of them (the reviews of a verb walk through its persons); a
// wrong answer asks the same key again with the next sentence of it. Within a key the sentences come round
// in turn, so none repeats before all were used. `avoid`: the sentence shown last (never twice in a row if
// there is another). Returns { idx, slot } (slot: the key) or null when no sentence spells a key's form.
function pickKeyed<K extends string>(
  sentences: readonly string[] | null | undefined,
  t: Keyed<K>,
  { right = 0, mistakes = 0, seed = 0, avoid = -1 }: PickOptions,
): { idx: number; slot: K } | null {
  const { slots, bySlot } = keyedSentences(sentences, t, seed);
  if (!slots.length) return null;
  const c = Math.max(0, right);
  let slot = slots[c % slots.length]!;
  let list = bySlot[slot]!;
  let j = (Math.floor(c / slots.length) + Math.max(0, mistakes)) % list.length;
  if (list[j] === avoid) {
    if (list.length > 1) j = (j + 1) % list.length;
    else if (slots.length > 1) {
      slot = slots[(c + 1) % slots.length]!;
      list = bySlot[slot]!;
      j = Math.floor(c / slots.length) % list.length;
    }
  }
  return { idx: list[j]!, slot };
}

// The sentence step 7 of a verb with forms shows, and its slot (pickKeyed over the present).
export const pickFormSentence = (
  sentences: readonly string[] | null | undefined,
  conj: Conj | null | undefined,
  opts: PickOptions = {},
): { idx: number; slot: Slot } | null => pickKeyed(sentences, present(conj), opts);

// The sentence step 7 of a past card shows (DESIGN 16.2): a Präteritum or a Perfekt one, by the rotation of
// pickKeyed over PAST_KEYS, so its reviews take turns between the tenses and walk through the persons. Returns
// { idx, tense, slot } or null when no sentence spells a past form.
export function pickPastSentence(
  sentences: readonly string[] | null | undefined,
  word: PastShape | null | undefined,
  opts: PickOptions = {},
): { idx: number; tense: Tense; slot: Slot } | null {
  const p = pickKeyed(sentences, pastTable(word), opts);
  return p && { idx: p.idx, ...keyOf(p.slot) };
}

/* ---------------- words of an example sentence (DESIGN 11.4) ---------------- */

const WORD_RE = /[\p{L}\p{M}]+(?:['’-][\p{L}\p{M}]+)*/gu;

// An example sentence as tokens: { text, part } between words, { word, mark, start, part } for a word (`mark`:
// inside a [[mark]]; `start`: the first word of a sentence, which may be capitalised only because of that;
// `part`: the index of the part of exercises.parseSentence() it belongs to).
export function sentenceTokens(sentence: string): SentenceToken[] {
  const out: SentenceToken[] = [];
  let start = true;
  parseSentence(sentence).forEach((p, part) => {
    const text = p.mark !== undefined ? p.mark : p.text;
    const between = (t: string): void => {
      out.push({ text: t, part });
      if (/[.!?]/.test(t)) start = true;
    };
    let last = 0;
    for (const m of text.matchAll(WORD_RE)) {
      if (m.index > last) between(text.slice(last, m.index));
      out.push({ word: m[0], mark: p.mark !== undefined, start, part });
      start = false;
      last = m.index + m[0].length;
    }
    if (last < text.length) between(text.slice(last));
  });
  return out;
}

const ADJ_ENDINGS = ["e", "en", "em", "er", "es"];
const isAdjective = (pos: string | null | undefined): boolean => /^adj/i.test(pos || "");
const cleanPlural = (pl: string): string[] =>
  String(pl)
    .split("/")
    .map((p) =>
      p
        .replace(/\s*\(.*?\)\s*/g, " ")
        .replace(/^die\s+/i, "")
        .trim(),
    )
    .filter(Boolean);

// Every written form of a word that a single word of a sentence can be: the word itself, `forms`, `conj` (the
// verb part of a separable form), the plural, adjective endings; a past card's Präteritum and participle.
export function lookupForms(word: LookupShape): string[] {
  const out = new Set<string>();
  const one = (f: string | null | undefined): void => {
    const s = String(f ?? "")
      .normalize("NFC")
      .trim();
    if (s && !/\s/.test(s)) out.add(s);
  };
  const first = (f: string | null | undefined): void =>
    one(
      String(f ?? "")
        .trim()
        .split(/\s+/)[0],
    );
  one(word.w);
  if (isPast(word)) {
    // a past card (DESIGN 16.1): its Präteritum (the verb part of a separable form, both du spellings) and its
    // participle; not its Perfekt, whose helper is a form of haben or sein
    for (const s of conjSlots(word.pret)) pretVariants(word, s).forEach(first);
    one(word.pp);
    return [...out];
  }
  for (const f of word.forms || []) (/\s/.test(f.trim()) ? first : one)(f);
  for (const s of conjSlots(word.conj)) first(word.conj![s]);
  if (word.pl) cleanPlural(word.pl).forEach(one);
  if (isAdjective(word.pos) && !/\s/.test(word.w) && /^\p{Ll}/u.test(word.w))
    for (const e of ADJ_ENDINGS) one(word.w.endsWith("e") && e.startsWith("e") ? word.w + e.slice(1) : word.w + e);
  return [...out];
}

// The lookup table: written form -> word ids, over words in learning order ({ id, w, forms, conj, pl, pos }), a past
// card first for its own forms.
// The words of a phrase ("zu Hause", "Auf Wiederhören") go in as weaker entries (key PHRASE + word), found after
// the words themselves.
export const PHRASE = "\u0001";
export function buildLookup(words: readonly (LookupShape & { id: string })[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  const past = new Set<string>(); // the past cards put so far
  // `first`: before the words that are no past card, after the past cards put already (learning order among them)
  const put = (key: string, id: string, first = false): void => {
    if (!map.has(key)) map.set(key, []);
    const ids = map.get(key)!;
    if (ids.includes(id)) return;
    if (!first) ids.push(id);
    else {
      const at = ids.findIndex((x) => !past.has(x));
      ids.splice(at < 0 ? ids.length : at, 0, id);
    }
  };
  for (const w of words) {
    // a past card's forms lead to it before any word listed earlier with them (its present card's participle, war of
    // sein): DESIGN 16.1, "a past form leads to the past card"
    if (isPast(w)) past.add(w.id);
    for (const f of lookupForms(w)) put(f, w.id, isPast(w));
    if (/\s/.test(w.w.trim()))
      for (const m of w.w.normalize("NFC").matchAll(WORD_RE)) if ([...m[0]].length >= 3) put(PHRASE + m[0], w.id);
  }
  return map;
}

// The words a token of a sentence can be. Exact spelling; at the start of a sentence also with a small first
// letter. `own`: the word the sentence belongs to (first when it matches, or always for a marked token);
// `preferred(id)`: true for words of the enabled sets, which come before the others.
export function lookupWord(
  map: ReadonlyMap<string, readonly string[]>,
  token: string,
  {
    start = false,
    mark = false,
    own = null,
    preferred = () => true,
  }: {
    start?: boolean;
    mark?: boolean;
    own?: string | null;
    preferred?: (id: string) => boolean;
  } = {},
): string[] {
  const word = String(token).normalize("NFC");
  const keys = [word];
  if (start) keys.push(word[0]!.toLowerCase() + word.slice(1), word.toLowerCase());
  const tier = (prefix: string, skip: readonly string[]): string[] => {
    const found: string[] = [];
    for (const k of keys)
      for (const id of map.get(prefix + k) || []) if (!found.includes(id) && !skip.includes(id)) found.push(id);
    return [...found.filter((id) => preferred(id)), ...found.filter((id) => !preferred(id))];
  };
  const words = tier("", []);
  const ranked = [...words, ...tier(PHRASE, words)];
  if (own && (mark || ranked.includes(own))) return [own, ...ranked.filter((id) => id !== own)];
  return ranked;
}

// The other words of the loaded sets that a typed answer spells (DESIGN 11.2: a gap may fit several words, "Ich
// ___ in Berlin."): their ids, the asked word left out; [] when it is no word of the sets. The first word of what
// was typed counts (the verb part of a separable form); any case.
export function otherWords(
  map: ReadonlyMap<string, readonly string[]>,
  typed: string | null | undefined,
  ownId: string,
): string[] {
  const word = String(typed ?? "")
    .normalize("NFC")
    .trim()
    .split(/\s+/)[0]!;
  if (!word) return [];
  const ids = [...lookupWord(map, word, { start: true }), ...lookupWord(map, word[0]!.toUpperCase() + word.slice(1))];
  return [...new Set(ids)].filter((id) => id !== ownId);
}
