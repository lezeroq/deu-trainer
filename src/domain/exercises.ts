// Building an exercise from a word (DESIGN section 5) and judging typed answers.
// Pure: no DOM, no storage; randomness comes from the `rng` passed in, so tests can seed it.
//
// A word here is the app's `Word` (types.ts), or the part of it a function reads.
import type { Article, Rng, Word } from "./types.ts";

// The exercises by id, as the engine, the drills and the app name them: levels "0".."5" and "5a", a forms word's
// forms choice "fc", forms typing "ft" and form in a sentence "fs", the article exercise "art" (ART), and a
// sentence card's (DESIGN 15.2) choice of the translation "sc", word order "so", blanks "sg", first-letter hints
// "sh" and the whole sentence "sw", and a past card's (DESIGN 16.2) Präteritum choice "pc", Perfekt choice "pp",
// Präteritum typed "pt" and Perfekt typed "pf".
export type ExerciseId =
  | "0"
  | "1"
  | "2"
  | "3"
  | "4"
  | "5"
  | "5a"
  | "fc"
  | "ft"
  | "fs"
  | "art"
  | "sc"
  | "so"
  | "sg"
  | "sh"
  | "sw"
  | "pc"
  | "pp"
  | "pt"
  | "pf";
// What the display and article functions read of a word: the app's Word, a set's word, or less (no `a`, no `pl`).
export type WordShape = Pick<Word, "w" | "pos"> & { a?: readonly string[] | null; pl?: string | null };
// The verdict of judge().
export type Verdict = "ok" | "form" | "synonym" | "wrong" | "empty";
// A part of a sentence: plain text, or the text of a mark (`[[...]]`).
export type SentencePart = { text: string; mark?: undefined } | { mark: string; text?: undefined };

export const VOWELS = "aeiouäöüy";
const CONSONANTS = "bcdfghjklmnpqrstvwxz";
export const ARTICLES: Article[] = ["der", "die", "das"];

const isVowel = (c: string): boolean => VOWELS.includes(c.toLowerCase());
// Letters and digits are typed or placed; spaces, hyphens, apostrophes and dots are fixed in place.
export const isLetter = (c: string): boolean => /[\p{L}\p{N}]/u.test(c);

// The items in a random order (Fisher–Yates over `rng`): the one shuffle of the app.
export function shuffle<T>(arr: readonly T[], rng: Rng): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

function sample<T>(arr: readonly T[], n: number, rng: Rng): T[] {
  return shuffle(arr, rng).slice(0, n);
}

/* ---------------- comparing typed text ---------------- */

// The kinds of apostrophe read as "'" (‚ too, the German low quote) and of hyphen read as "-" (the soft hyphen
// too): norm() and the spelling check of sentences (checkWords) read typed text the same way.
const APOSTROPHES = /[\u2018\u2019\u201a\u201b\u02bc\u0060\u00b4]/g;
const HYPHENS = /[\u2010-\u2015\u2212\u00ad]/g;

// Lower case, one kind of apostrophe, hyphen and space, the dots of a gap ("vom ... bis") a space, no trailing
// sentence punctuation.
export function norm(s: string | null | undefined): string {
  return String(s ?? "")
    .normalize("NFC")
    .toLowerCase()
    .replace(APOSTROPHES, "'")
    .replace(HYPHENS, "-")
    .replace(/\.{2,}|…/g, " ")
    .replace(/[\s\u00a0\u2000-\u200b\u202f\u205f\u3000]+/g, " ")
    .replace(/\s*-\s*/g, "-")
    .trim()
    .replace(/[\s.!?,;:]+$/, "")
    .trim();
}

// As norm(), with ä ö ü ß spelled out, so "Strasse" matches "Straße".
export function fold(s: string | null | undefined): string {
  return norm(s).replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss");
}

export const same = (a: string | null | undefined, b: string | null | undefined): boolean => fold(a) === fold(b);

const ARTICLE_PREFIX = /^(der|die|das|den|dem|des)\s+/i;

// A noun typed with an article in front (DESIGN 21, level 5a): `rest` the text without it; `article` the one typed
// when it is der, die or das (the picker's), else null. A `target` that itself starts with an article keeps its
// text whole.
export function splitArticle(typed: string, target: string): { article: Article | null; rest: string } {
  const lead = typed.trimStart();
  const m = ARTICLE_PREFIX.exec(lead);
  if (!m || ARTICLE_PREFIX.test(target) || !lead.slice(m[0].length).trim()) return { article: null, rest: typed };
  const a = m[1]!.toLowerCase();
  return { article: (ARTICLES as string[]).includes(a) ? (a as Article) : null, rest: lead.slice(m[0].length) };
}

// Judges a typed answer.
//   target  the expected text (the form in the sentence on level 5, the answer on 5a)
//   word    the word asked for; forms: its known forms (data/forms.json), base form included or not
//   others  words with the same gloss: [{ w, forms }]
// Returns "ok", "form" (right word, wrong form), "synonym" (another word with this meaning), "wrong" or "empty".
export function judge(
  input: string | null | undefined,
  {
    target,
    word,
    forms = [],
    others = [],
  }: {
    target: string;
    word?: Pick<Word, "w" | "pos"> | null;
    forms?: readonly string[];
    others?: readonly { w: string; forms?: readonly string[] | null }[];
  },
): Verdict {
  let typed = norm(input);
  if (!typed) return "empty";
  if (word && word.pos === "noun" && !ARTICLE_PREFIX.test(target)) typed = typed.replace(ARTICLE_PREFIX, "");
  if (same(typed, target)) return "ok";
  if (word && [word.w, ...forms].some((f) => same(typed, f))) return "form";
  for (const o of others) if ([o.w, ...(o.forms || [])].some((f) => same(typed, f))) return "synonym";
  return "wrong";
}

/* ---------------- typed answers ---------------- */

// What a typed word does (levels 5 and 5a; DESIGN 7, 20, 21): a note that keeps the question open (the article is
// not picked yet, nothing typed), one more try (another form of the word, a synonym, or on level 5 another word of the
// sets that fits the gap), or the answer: the word right or not, and the word as answered, trimmed and without a
// typed article.
export type TypedResult =
  | { kind: "note"; why: "pickArticle" | "empty" }
  | { kind: "retry"; why: "form" | "synonym" | "otherWord" }
  | { kind: "answer"; ok: boolean; word: string };

// Judges a typed word. An article typed in front of it where the article is asked is the pick (DESIGN 21): `article`
// is that pick (null: none typed), which takes the place of `q.article`, the one tapped. `retried`: the one more try
// is used up; `fitsOther(typed)`: another word of the sets fits the gap (level 5 only).
export function judgeTyped(
  typed: string,
  q: {
    target: string;
    word: Pick<Word, "w" | "pos">;
    forms: readonly string[];
    others: readonly { w: string; forms?: readonly string[] | null }[];
    askArticle: boolean;
    article: Article | null;
    retried: boolean;
    fitsOther?: ((typed: string) => boolean) | null;
  },
): { article: Article | null; result: TypedResult } {
  const split = q.askArticle ? splitArticle(typed, q.target) : { article: null, rest: typed };
  const article = split.article;
  if (q.askArticle && !(article ?? q.article)) return { article, result: { kind: "note", why: "pickArticle" } };
  const v = judge(split.rest, { target: q.target, word: q.word, forms: q.forms, others: q.others });
  if (v === "empty") return { article, result: { kind: "note", why: "empty" } };
  if ((v === "form" || v === "synonym") && !q.retried) return { article, result: { kind: "retry", why: v } };
  // without an article in front: "die" is a word of the sets itself, whatever noun follows it
  if (v === "wrong" && !q.retried && q.fitsOther?.(splitArticle(typed, q.target).rest))
    return { article, result: { kind: "retry", why: "otherWord" } };
  return { article, result: { kind: "answer", ok: v === "ok", word: split.rest.trim() } };
}

// A word's answer with its article where one is asked (levels 3, 4 and 5a; DESIGN 20): a wrong article makes it
// wrong, unless the word is right and a wrong article is forgiven (`forgive`): then it is right and `forgiven`. The
// given answer is the article picked and the word as answered.
export function answerWithArticle(
  word: { a: readonly string[] },
  q: { wordOk: boolean; given: string; askArticle: boolean; article: Article | null; forgive: boolean },
): { ok: boolean; given: string; forgiven: boolean } {
  const articleOk = !q.askArticle || articleRight(word, q.article);
  const forgiven = q.wordOk && !articleOk && q.forgive;
  const given = q.askArticle && q.article ? `${q.article} ${q.given}` : q.given;
  return { ok: q.wordOk && (articleOk || forgiven), given, forgiven };
}

// The gaps of one answer (a verb's gaps, a sentence card's blanks) before they are judged: null when every gap holds
// something. Else the first empty gap, where the focus goes, and whether it gets a note: Enter in a gap moves on to a
// later empty one without a note while another gap is filled; otherwise an empty gap gets one. `from`: the gap with
// the focus (-1: none).
export function emptyGap(values: readonly string[], from: number): { at: number; note: boolean } | null {
  const at = values.findIndex((v) => !v.trim());
  if (at < 0) return null;
  return { at, note: !(from >= 0 && at > from && values.some((v) => v.trim())) };
}

/* ---------------- level 1: choice ---------------- */

const RANK_WINDOW = 40;

// Another word for the two-option choice: same part of speech, another gloss and spelling, close in rank,
// preferably of similar length or with the same first letter.
// words: all words in rank order; idx: the word's position in it.
export function distractor<T extends Pick<Word, "id" | "w" | "ru" | "pos">>(
  words: readonly T[],
  idx: number,
  rng: Rng,
): T | null {
  const word = words[idx]!;
  const ok = (o: T): boolean => o.id !== word.id && o.ru !== word.ru && fold(o.w) !== fold(word.w);
  let pool: T[] = [];
  for (let span = RANK_WINDOW; !pool.length; span *= 4) {
    const lo = Math.max(0, idx - span),
      hi = Math.min(words.length, idx + span + 1);
    pool = words.slice(lo, hi).filter((o) => o.pos === word.pos && ok(o));
    if (lo === 0 && hi === words.length) break;
  }
  if (!pool.length) pool = words.filter(ok);
  if (!pool.length) return null;
  const pos = new Map(words.map((o, i) => [o.id, i] as const));
  const score = (o: T): number => {
    let s = Math.abs(pos.get(o.id)! - idx) / RANK_WINDOW;
    if (Math.abs(o.w.length - word.w.length) <= 2) s -= 0.6;
    if (o.w[0]!.toLowerCase() === word.w[0]!.toLowerCase()) s -= 0.4;
    return s + rng() * 0.3;
  };
  return pool.map((o) => [score(o), o] as const).sort((a, b) => a[0] - b[0])[0]![1];
}

/* ---------------- level 2: vowels ---------------- */

// Blanks 2 vowels of words up to 5 letters, 3 of 6–9, 4 of longer ones (never more than there are, at least 1).
// Words without a vowel (SMS, DVD) get one letter blanked and letter buttons instead.
// Returns { chars, blanks: positions in order, need: the letters to tap, in order, options: up to 6 buttons }.
export function blankVowels(
  text: string,
  rng: Rng,
): { chars: string[]; blanks: number[]; need: string[]; options: string[] } {
  const chars = [...text];
  const letters = chars.filter(isLetter).length;
  let positions = chars.map((c, i) => (isVowel(c) ? i : -1)).filter((i) => i >= 0);
  let alphabet = VOWELS;
  if (!positions.length) {
    positions = chars.map((c, i) => (/\p{L}/u.test(c) ? i : -1)).filter((i) => i >= 0);
    alphabet = CONSONANTS;
  }
  const want = letters <= 5 ? 2 : letters <= 9 ? 3 : 4;
  const n = alphabet === VOWELS ? Math.max(1, Math.min(want, positions.length)) : 1;
  const blanks = sample(positions, n, rng).sort((a, b) => a - b);
  const need = blanks.map((i) => chars[i]!.toLowerCase());
  const options = [...new Set(need)];
  for (const c of shuffle([...alphabet], rng)) {
    if (options.length >= 6) break;
    if (!options.includes(c)) options.push(c);
  }
  options.sort((a, b) => alphabet.indexOf(a) - alphabet.indexOf(b));
  return { chars, blanks, need, options };
}

// Filling the blanks (level 2): the learner fills them in any order; nothing is judged until "check".
// The next blank to fill after `from` (wrapping round), or null when every blank is filled.
export function nextEmpty(filled: readonly (string | null)[], from = -1): number | null {
  for (let k = 1; k <= filled.length; k++) {
    const i = (from + k + filled.length) % filled.length;
    if (filled[i] == null) return i;
  }
  return null;
}

// Judges a filled set of blanks once: right only when every blank holds its letter (an empty one is wrong).
// filled: the letter in each blank or null; need: the right letters. Returns { ok, marks } with a mark per blank:
// true (right), false (wrong letter) or null (left empty).
export function judgeBlanks(
  filled: readonly (string | null)[],
  need: readonly string[],
): { ok: boolean; marks: (boolean | null)[] } {
  const marks = need.map((c, i) => (filled[i] == null ? null : filled[i].toLowerCase() === c.toLowerCase()));
  return { ok: marks.every((m) => m === true), marks };
}

// The word as entered: the letters of the blanks in place, an empty blank as "_".
export const enteredWord = (
  chars: readonly string[],
  blanks: readonly number[],
  filled: readonly (string | null)[],
): string => chars.map((ch, i) => (blanks.includes(i) ? (filled[blanks.indexOf(i)] ?? "_") : ch)).join("");

/* ---------------- levels 3 and 4: letter tiles ---------------- */

// Letters a learner plausibly confuses with each letter.
const NEAR: Record<string, string[]> = {
  a: ["ä", "e", "o"],
  e: ["ä", "i", "a"],
  i: ["e", "ü", "j"],
  o: ["ö", "u", "a"],
  u: ["ü", "o"],
  ä: ["a", "e"],
  ö: ["o", "ü"],
  ü: ["u", "i", "y"],
  y: ["i", "j", "ü"],
  s: ["ß", "z"],
  ß: ["s"],
  z: ["s", "c"],
  d: ["t"],
  t: ["d"],
  b: ["p"],
  p: ["b"],
  g: ["k"],
  k: ["g", "c"],
  c: ["k", "z"],
  f: ["v", "w"],
  v: ["f", "w"],
  w: ["v"],
  m: ["n"],
  n: ["m"],
  l: ["r"],
  r: ["l"],
  h: ["ch"],
};
const FILLER = "enrstaiolu";

// 2–4 wrong letters that are not in the word: neighbours of its letters first.
export function distractorLetters(text: string, rng: Rng): string[] {
  const present = new Set([...text.toLowerCase()].filter(isLetter));
  const letters = [...present].length;
  const len = [...text].filter(isLetter).length;
  const n = len <= 5 ? 2 : len <= 9 ? 3 : 4;
  const near = shuffle([...new Set([...present].flatMap((c) => NEAR[c] || []))], rng).filter(
    (c) => c.length === 1 && !present.has(c),
  );
  const out = near.slice(0, n);
  for (const c of shuffle([...FILLER], rng)) {
    if (out.length >= n || letters + out.length >= 30) break;
    if (!present.has(c) && !out.includes(c)) out.push(c);
  }
  return out;
}

// Slots for the word (fixed characters prefilled) and shuffled tiles { id, ch }.
export function buildTiles(
  text: string,
  rng: Rng,
  withDistractors = false,
): { chars: string[]; slots: (string | null)[]; tiles: { id: number; ch: string }[] } {
  const chars = [...text];
  const slots = chars.map((c) => (isLetter(c) ? null : c));
  const letters = chars.filter(isLetter);
  const extra = withDistractors ? distractorLetters(text, rng) : [];
  const all = letters.concat(extra);
  let order = shuffle(all, rng);
  for (let i = 0; i < 5 && all.length > 1 && order.slice(0, letters.length).join("") === letters.join(""); i++)
    order = shuffle(all, rng);
  return { chars, slots, tiles: order.map((ch, id) => ({ id, ch })) };
}

// The text a filled set of slots spells; true when it matches the word (case does not matter).
export const spelled = (slots: readonly (string | null)[]): string => slots.map((s) => (s == null ? "" : s)).join("");
export const tilesRight = (slots: readonly (string | null)[], text: string): boolean =>
  slots.every((s) => s != null) && norm(spelled(slots)) === norm(text);

// The tiles of levels 3 and 4 as buildTiles makes them, and `used`: the tile placed in each slot (null: none).
type Placed = Pick<ReturnType<typeof buildTiles>, "chars" | "slots" | "tiles">;
// What each slot holds: a fixed character itself, a slot its tile's letter, an empty slot null.
export function placedLetters(t: Placed, used: readonly (number | null)[]): (string | null)[] {
  return t.chars.map((ch, i) => {
    const id = used[i];
    return t.slots[i] !== null ? ch : id == null ? null : t.tiles[id]!.ch;
  });
}
// Once answered, each slot of the word right (true) or wrong (false, an empty one too); a fixed character null.
export function tileMarks(t: Placed, used: readonly (number | null)[]): (boolean | null)[] {
  const placed = placedLetters(t, used);
  return t.chars.map((ch, i) => (t.slots[i] !== null ? null : same(placed[i] ?? "", ch)));
}

/* ---------------- level 5: gap in a sentence ---------------- */

// "Der [[Tag]] ist schön." -> [{ text: "Der " }, { mark: "Tag" }, { text: " ist schön." }]
export function parseSentence(s: string): SentencePart[] {
  const parts: SentencePart[] = [];
  const re = /\[\[(.+?)\]\]/g;
  let last = 0,
    m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (m.index > last) parts.push({ text: s.slice(last, m.index) });
    parts.push({ mark: m[1]! });
    last = re.lastIndex;
  }
  if (last < s.length) parts.push({ text: s.slice(last) });
  return parts;
}

export const marksIn = (s: string): number => (s.match(/\[\[.+?\]\]/g) || []).length;
export const plainSentence = (s: string): string => s.replace(/\[\[(.+?)\]\]/g, "$1");

// Index of a sentence with exactly one mark, not the one shown last time if there is another; -1 if none.
export function pickGapSentence(
  sentences: readonly string[] | null | undefined,
  lastIdx: number | undefined,
  rng: Rng,
): number {
  const ok = (sentences || []).map((s, i) => (marksIn(s) === 1 ? i : -1)).filter((i) => i >= 0);
  if (!ok.length) return -1;
  const pool = ok.length > 1 ? ok.filter((i) => i !== lastIdx) : ok;
  return pool[Math.floor(rng() * pool.length)]!;
}

// A sentence for the card: the first marked one (the content's simplest), else the first one.
export function cardSentence(sentences: readonly string[] | null | undefined): string | null {
  if (!sentences || !sentences.length) return null;
  return sentences.find((s) => marksIn(s) >= 1) || sentences[0]!;
}

/* ---------------- display ---------------- */

const capitalized = (w: string): boolean => /^\p{Lu}/u.test(w);

// "der Tag", "der/die Angestellte", "Schweiz" (no article known).
export function withArticle(word: WordShape): string {
  if (word.pos !== "noun" || !word.a || !word.a.length) return word.w;
  return `${word.a.join("/")} ${word.w}`;
}

// "die Tage" for the plural line; a lower-case plural ("heiße Schokoladen") keeps its own form.
export function pluralText(word: WordShape): string | null {
  if (!word.pl) return null;
  return capitalized(word.pl) || word.pl.startsWith("3") ? `die ${word.pl}` : word.pl;
}

// Nouns with a known article get the der/die/das question on levels 3, 4 and 5a, always (DESIGN 20).
export const asksArticle = (word: WordShape, ex: ExerciseId): boolean =>
  word.pos === "noun" && !!word.a && word.a.length > 0 && ["3", "4", "5a"].includes(ex);

export const articleRight = (word: { a: readonly string[] }, picked: string | null | undefined): boolean =>
  (word.a as readonly (string | null | undefined)[]).includes(picked);

/* ---------------- the article exercise (DESIGN 13) ---------------- */

// Exercise id of the article exercise: the noun without its article, the three articles to tap.
export const ART = "art";

// Which words get it: a noun with at least one article. Nothing else decides it.
export const hasArticleExercise = (word: WordShape | null | undefined): word is WordShape & { a: readonly string[] } =>
  !!word && word.pos === "noun" && Array.isArray(word.a) && word.a.length > 0;

// The exercise for a word: the noun as shown after the gap, the buttons in their fixed order, the right ones.
export function buildArticleExercise(
  word: WordShape | null | undefined,
): { noun: string; options: Article[]; right: Article[] } | null {
  if (!hasArticleExercise(word)) return null;
  return { noun: word.w, options: ARTICLES.slice(), right: ARTICLES.filter((a) => word.a.includes(a)) };
}

// A tapped article: right when it is one of the noun's (two articles: either). `picked` null is "don't know".
// Returns { ok, given: what to show as the answer ("das Tisch"), right: the whole word ("der Tisch") }.
export function judgeArticle(
  word: WordShape & { a: readonly string[] },
  picked: string | null | undefined,
): { ok: boolean; given: string | null; right: string } {
  const ok = !!picked && articleRight(word, picked);
  return { ok, given: picked ? `${picked} ${word.w}` : null, right: withArticle(word) };
}

/* ---------------- sentence cards (DESIGN 15) ---------------- */

// Which words are sentence cards: `pos` "sentence". Nothing else decides it.
export const isSentence = (word: { pos?: string | null }): boolean => word.pos === "sentence";

// Punctuation that the spelling check ignores and that is not part of a tile (DESIGN 15.3): . , ! ? ; : and the
// quotes, brackets, dashes and ellipsis around words. Apostrophes stay ("geht's").
const PUNCT = `.,!?;:"«»()\\[\\]„“”‟‹›…\\-\u2010-\u2015\u2212`;
const PUNCT_RUN = new RegExp(`[${PUNCT}]+`, "gu");
const PUNCT_ENDS = new RegExp(`^[${PUNCT}]+|[${PUNCT}]+$`, "gu");
const SENTENCE_END = /[.!?…]+$/u; // what ends a sentence; a closing quote or bracket stays with the last word

// The words of a typed or right sentence for the check: lower case, ä ö ü ß spelled out, a hyphen inside a word
// removed ("E-Mail" is "email"), any other punctuation a space ("dahin,herzliche" is two words), split at spaces;
// apostrophes stay inside a word ("geht's") and go at its ends (‚ja‘).
function checkWords(s: string): string[] {
  return String(s ?? "")
    .normalize("NFC")
    .toLowerCase()
    .replace(APOSTROPHES, "'")
    .replace(HYPHENS, "-")
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .replace(/([\p{L}\p{N}])-+(?=[\p{L}\p{N}])/gu, "$1") // no lookbehind: Safari before 16.4 cannot parse it
    .replace(PUNCT_RUN, " ")
    .split(/[\s\u00a0\u2000-\u200b\u202f\u205f\u3000]+/)
    .map((w) => w.replace(/^'+|'+$/g, ""))
    .filter(Boolean);
}

// The edit distance of two words: insert, delete or change a letter, a swap of two neighbours, each 1 (Damerau,
// optimal string alignment).
function editDistance(a: string, b: string): number {
  const x = [...a],
    y = [...b];
  const d = Array.from({ length: x.length + 1 }, (_, i) => Array.from({ length: y.length + 1 }, (_, j) => i || j));
  for (let i = 1; i <= x.length; i++)
    for (let j = 1; j <= y.length; j++) {
      const row = d[i]!;
      row[j] = Math.min(d[i - 1]![j]! + 1, row[j - 1]! + 1, d[i - 1]![j - 1]! + (x[i - 1] === y[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && x[i - 1] === y[j - 2] && x[i - 2] === y[j - 1])
        row[j] = Math.min(row[j]!, d[i - 2]![j - 2]! + 1);
    }
  return d[x.length]![y.length]!;
}

// The edit distance a word may be off by (DESIGN 15.3, owner): none for a right word of up to 3 letters (mir/dir,
// Es/Er, am/an differ in meaning), 1 for 4–5 letters, 2 for longer ones; letters as normalised ("schön" is
// "schoen", 6; an apostrophe is no letter).
const typoLimit = (word: string): number => {
  const n = [...word].filter(isLetter).length;
  return n <= 3 ? 0 : n <= 5 ? 1 : 2;
};

// The spelling check of a typed sentence or a typed blank (DESIGN 15.3), word by word against the right one: the
// same number of words in the same order, each within its typoLimit. Returns { ok, typos }: typos are the indexes
// of the right words that were typed with a typo within their limit (none when the word count differs).
export function checkSentence(typed: string, right: string): { ok: boolean; typos: number[] } {
  const t = checkWords(typed),
    r = checkWords(right);
  if (t.length !== r.length) return { ok: false, typos: [] };
  let ok = true;
  const typos: number[] = [];
  r.forEach((w, i) => {
    const d = editDistance(t[i]!, w);
    if (d > typoLimit(w)) ok = false;
    else if (d > 0) typos.push(i);
  });
  return { ok, typos };
}

// The words of a sentence as tiles (level 2) and blanks (level 3): split at spaces, the punctuation at each
// word's ends removed, spelling kept ("Kommst Du mit?" -> Kommst, Du, mit).
export function sentenceWords(w: string): string[] {
  return w
    .normalize("NFC")
    .split(/\s+/)
    .map((x) => x.replace(PUNCT_ENDS, ""))
    .filter(Boolean);
}

// The sentence as shown around its words (level 3's blanks, the sheet's typo marks): each token between spaces as
// the punctuation before its word, the word (sentenceWords' word `i`) and the punctuation after; a token of
// punctuation alone ("–") is all `pre`, with `i` -1.
export function sentenceParts(w: string): { pre: string; word: string; post: string; i: number }[] {
  let i = 0;
  return w
    .normalize("NFC")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((token) => {
      const word = token.replace(PUNCT_ENDS, "");
      if (!word) return { pre: token, word: "", post: "", i: -1 };
      const at = token.indexOf(word);
      return { pre: token.slice(0, at), word, post: token.slice(at + word.length), i: i++ };
    });
}

// The sentence's final punctuation, shown after the slots of level 2 ("?", "!", "?!", "…"; "" when it has none):
// only . ! ? and …, so "„Ja“." ends in ".".
export function sentenceEnd(w: string): string {
  return (w.trim().match(SENTENCE_END) || [""])[0];
}

// Level 1 (sc): the right translation and two others, all different, in random order. others: the other sentence
// cards of the enabled sets (the word itself among them is skipped by its text); when they give fewer than two
// different translations, the rest comes from `fill` (the other enabled words). With nothing to take from there is
// only the right option.
export function buildSentenceChoice(
  word: { ru: string },
  others: readonly { ru: string }[],
  rng: Rng,
  fill: readonly { ru: string }[] = [],
): { options: string[]; right: number } {
  const seen = new Set([norm(word.ru)]);
  // the translations of `list` not seen yet, each once
  const fresh = (list: readonly { ru: string }[]): string[] => {
    const out: string[] = [];
    for (const o of list)
      if (!seen.has(norm(o.ru))) {
        seen.add(norm(o.ru));
        out.push(o.ru);
      }
    return out;
  };
  const wrong = sample(fresh(others), 2, rng);
  if (wrong.length < 2) wrong.push(...sample(fresh(fill), 2 - wrong.length, rng));
  const options = shuffle([word.ru, ...wrong], rng);
  return { options, right: options.indexOf(word.ru) };
}

// Level 2 (so): the sentence's words as shuffled tiles, never already in the right order when it has two
// different words or more (equal words, as same() sees them, count as one).
export function buildOrder(w: string, rng: Rng): { tiles: string[] } {
  const words = sentenceWords(w);
  let tiles = shuffle(words, rng);
  for (let i = 0; i < 5 && orderRight(tiles, w); i++) tiles = shuffle(words, rng);
  if (orderRight(tiles, w)) {
    const k = tiles.findIndex((x, j) => j > 0 && !same(x, tiles[j - 1]));
    if (k > 0) [tiles[k - 1], tiles[k]] = [tiles[k]!, tiles[k - 1]!];
  }
  return { tiles };
}

// The placed tiles are the sentence's words in order; equal words are interchangeable (compared with same()).
export function orderRight(placed: readonly string[], w: string): boolean {
  const words = sentenceWords(w);
  return placed.length === words.length && words.every((x, i) => same(placed[i], x));
}
// Once answered, each slot of level 2 right or wrong by the same comparison; an empty slot (null) null.
export function orderMarks(placed: readonly (string | null)[], w: string): (boolean | null)[] {
  const words = sentenceWords(w);
  return placed.map((p, i) => (p === null ? null : same(p, words[i])));
}

// A sentence card's blanks typed (level 3): each typed word against its word by checkSentence (DESIGN 15.3). `typos`:
// the blanked words typed with a typo within their limit; `given`: the sentence with the typed words in its blanks.
export function checkBlanks(
  w: string,
  blanks: readonly number[],
  values: readonly string[],
): { ok: boolean; typos: number[]; given: string } {
  const words = sentenceWords(w);
  const checks = blanks.map((b, k) => checkSentence(values[k] ?? "", words[b]!));
  const given = sentenceParts(w)
    .map((p) => {
      const k = blanks.indexOf(p.i);
      return k < 0 ? p.pre + p.word + p.post : p.pre + values[k]!.trim() + p.post;
    })
    .join(" ");
  return { ok: checks.every((x) => x.ok), typos: blanks.filter((_, k) => checks[k]!.typos.length), given };
}

// Level 3 (sg): the indexes of the words to blank (sentenceWords), in order. 1 for a sentence of up to 4 words,
// else 2; at random among the words of 3 letters or more, filled up from the shorter ones when fewer qualify.
// avoid: the words blanked last time; other words are taken where the rule allows.
export function pickBlanks(w: string, rng: Rng, avoid: readonly number[] = []): number[] {
  const words = sentenceWords(w);
  const n = Math.min(words.length, words.length <= 4 ? 1 : 2);
  const long = (i: number): boolean => [...words[i]!].filter(isLetter).length >= 3;
  const all = words.map((_, i) => i);
  const tiers = [
    all.filter((i) => long(i) && !avoid.includes(i)),
    all.filter((i) => long(i) && avoid.includes(i)),
    all.filter((i) => !long(i) && !avoid.includes(i)),
    all.filter((i) => !long(i) && avoid.includes(i)),
  ];
  const out: number[] = [];
  for (const tier of tiers) out.push(...sample(tier, n - out.length, rng));
  return out.sort((a, b) => a - b);
}

// Level 4 (sh): each word as its first letter and a "_" for every further letter, everything else kept
// ("Kommst Du mit?" -> "K_____ D_ m__?").
export function hintOf(w: string): string {
  return w
    .normalize("NFC")
    .split(/(\s+)/)
    .map((part) => {
      let first = true;
      return [...part]
        .map((c) => {
          if (!isLetter(c)) return c;
          if (first) {
            first = false;
            return c;
          }
          return "_";
        })
        .join("");
    })
    .join("");
}
