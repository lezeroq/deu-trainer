// Speaking (DESIGN 23): the exam cards, the AI's three tasks with their prompts and the checks of what it returns
// (23.8), the stored part `speak` (23.7) with its history and the day counts (23.4). Pure.
import type { AiTask, Why } from "./ai.ts";
import type { Rng } from "./types.ts";

// data/speaking/cards.json (23.2): topics, each with its words.
export interface CardWord {
  w: string;
  ru: string;
}
export interface Topic {
  id: string;
  de: string;
  ru: string;
  words: CardWord[];
}
export interface Cards {
  topics: Topic[];
}

// The turn of a card: the learner asks (the AI checks and answers) or the AI asks (the learner answers).
export type Mode = "ask" | "answer";

// The AI's own German with its translation and `gl`, its words' Russian meanings (the word as written → its meaning
// there), so a word not in the loaded sets still opens a card (DESIGN 23.3).
export type Gloss = Record<string, string>;
export interface DeRu {
  de: string;
  ru: string;
  gl?: Gloss;
}
export interface Table {
  head: string[];
  rows: string[][];
}
// `kind`: "content" for a question without the card's word or no question, an answer about something else;
// "grammar" (also when absent: entries stored before it) for any other.
export type MistakeKind = "grammar" | "content";
export interface Mistake {
  was: string;
  fix: string;
  why: string;
  kind?: MistakeKind;
  table?: Table;
}
export interface Tip {
  ru: string;
  de?: string;
}
// The checked answer of a check (23.8): `ok` exactly when there are no mistakes; `fixed` the learner's own sentence
// when it is right; `reply` only on "ask"; `natural` how a native speaker would say it, never a mistake (last, so a
// stored entry's JSON keeps its key order).
export interface Checked {
  ok: boolean;
  fixed: string;
  ru: string;
  mistakes: Mistake[];
  tips: Tip[];
  reply?: DeRu;
  natural?: DeRu;
}

// A card done: when (ms), the card, the AI's question on "answer", what the learner wrote and the checked result.
export interface Entry {
  id: string;
  at: number;
  topic: string;
  word: string;
  mode: Mode;
  q?: DeRu;
  mine: string;
  result: Checked;
}

// A day's counts: cards checked, right ones (wrong = n − ok).
export interface SpeakDay {
  n: number;
  ok: number;
}

// The stored part `speak` (da1:v2:speak): the turn counter, the history (newest first), the days.
export interface Speak {
  turn: number;
  history: Entry[];
  days: Record<string, SpeakDay>;
}

export const HISTORY_MAX = 300; // entries kept, the oldest dropped
export const STATS_MIN = 5; // a day shows with at least this many cards
export const STATS_DAYS = 14; // days shown

export const emptySpeak = (): Speak => ({ turn: 0, history: [], days: {} });

// The turn of the next card: they alternate, starting with the learner asking.
export const modeOf = (turn: number): Mode => (turn % 2 === 0 ? "ask" : "answer");

// The next random card (23.3), from the history alone: uniformly among the cards (topic and word) with the fewest
// entries, never `last` (the card just done) unless it is the only one. So every card comes before any repeats, and a
// cleared history starts over.
export function nextCard(
  cards: Cards,
  history: readonly Entry[],
  last: { topic: string; word: string } | null,
  rng: Rng,
): { topic: Topic; word: CardWord } | null {
  const key = (topic: string, word: string): string => `${topic}\n${word}`;
  const seen = new Map<string, number>();
  for (const e of history) seen.set(key(e.topic, e.word), (seen.get(key(e.topic, e.word)) ?? 0) + 1);
  const all = cards.topics.flatMap((topic) =>
    topic.words.map((word) => ({ topic, word, n: seen.get(key(topic.id, word.w)) ?? 0 })),
  );
  const others = last && all.length > 1 ? all.filter((x) => x.topic.id !== last.topic || x.word.w !== last.word) : all;
  const fewest = Math.min(...others.map((x) => x.n));
  const pool = others.filter((x) => x.n === fewest);
  const pick = pool[Math.floor(rng() * pool.length)];
  return pick ? { topic: pick.topic, word: pick.word } : null;
}

/* ---------------- checks of what the AI returns (23.8) ---------------- */

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((s) => typeof s === "string");
// A refusal: `why` is told the reason (the request log), the value is null.
const no = (why: Why | undefined, reason: string): null => {
  why?.(reason);
  return null;
};
// `why` for a part of the answer: its reasons prefixed with the part's name.
const inPart = (why: Why | undefined, part: string): Why | undefined => why && ((r) => why(`${part}.${r}`));

export const GLOSS_MAX = 30; // words in a gloss
export const GLOSS_LEN = 60; // characters of a word or its meaning

// A gloss: an object of at most GLOSS_MAX words, each a text → a text of at most GLOSS_LEN; anything else is none.
export function glossOf(v: unknown): Gloss | null {
  if (!isObj(v)) return null;
  const e = Object.entries(v);
  const ok = (x: unknown): boolean => isText(x) && x.length <= GLOSS_LEN;
  return e.length && e.length <= GLOSS_MAX && e.every(([k, x]) => ok(k) && ok(x))
    ? (Object.fromEntries(e) as Gloss)
    : null;
}

// German with its translation; a bad `gl` is dropped, not a failure.
export function deRuOf(v: unknown, why?: Why): DeRu | null {
  if (!isObj(v)) return no(why, "not an object");
  if (!isText(v.de)) return no(why, "de: not a text");
  if (!isText(v.ru)) return no(why, "ru: not a text");
  const gl = glossOf(v.gl);
  return { de: v.de.trim(), ru: v.ru.trim(), ...(gl ? { gl } : {}) };
}

// A table of forms: a head and rows of strings, all of the head's width; anything else is no table.
export function tableOf(v: unknown): Table | null {
  if (!isObj(v) || !isStrings(v.head) || !v.head.length || !Array.isArray(v.rows) || !v.rows.length) return null;
  const width = v.head.length;
  const rows = v.rows as unknown[];
  return rows.every((r) => isStrings(r) && r.length === width) ? { head: v.head, rows: rows as string[][] } : null;
}

function mistakeOf(v: unknown, why?: Why): Mistake | null {
  if (!isObj(v)) return no(why, "not an object");
  if (typeof v.was !== "string") return no(why, "was: not a string");
  if (!isText(v.fix)) return no(why, "fix: not a text");
  if (!isText(v.why)) return no(why, "why: not a text");
  const table = tableOf(v.table);
  const kind: { kind?: MistakeKind } = v.kind === "grammar" || v.kind === "content" ? { kind: v.kind } : {};
  return { was: v.was, fix: v.fix, why: v.why, ...kind, ...(table ? { table } : {}) };
}

const tipOf = (v: unknown): Tip | null =>
  isObj(v) && isText(v.ru) ? { ru: v.ru, ...(isText(v.de) ? { de: v.de } : {}) } : null;

// The check of a checked question or answer: every field there and of its type (a broken mistake refuses the whole,
// a broken tip, table or `natural` is dropped); `ok` follows the mistakes, and a right sentence is the learner's own
// `mine`.
export function checkedOf(v: unknown, mode: Mode, mine: string, why?: Why): Checked | null {
  if (!isObj(v)) return no(why, "not an object");
  if (!isText(v.fixed)) return no(why, "fixed: not a text");
  if (typeof v.ru !== "string") return no(why, "ru: not a string");
  if (!Array.isArray(v.mistakes)) return no(why, "mistakes: not a list");
  const mistakes = (v.mistakes as unknown[]).map((m, i) => mistakeOf(m, inPart(why, `mistakes[${i}]`)));
  if (mistakes.some((m) => !m)) return null;
  if (v.tips !== undefined && !Array.isArray(v.tips)) return no(why, "tips: not a list");
  const tips = ((v.tips as unknown[] | undefined) ?? []).map(tipOf).filter((t): t is Tip => !!t);
  const reply = mode === "ask" ? deRuOf(v.reply, inPart(why, "reply")) : null;
  if (mode === "ask" && !reply) return null;
  const natural = deRuOf(v.natural);
  const ok = mistakes.length === 0;
  return {
    ok,
    fixed: ok ? mine : v.fixed,
    ru: v.ru,
    mistakes: mistakes as Mistake[],
    tips,
    ...(mode === "ask" ? { reply: reply! } : {}),
    ...(natural ? { natural } : {}),
  };
}

/* ---------------- the prompts ---------------- */

const SYSTEM = `You are the partner and examiner in the Goethe-Zertifikat A1 exam, Sprechen Teil 2: a card shows a topic and a word; one person asks a question with the word, the other answers.
Your own German (a question, a reply, an example) uses only the most common A1 words (Goethe A1 Wortliste), the simple present, and is short.
Every explanation, tip and translation ("why", "ru") is written in Russian, in Cyrillic, never in German; a German grammar term may follow in parentheses, e.g. «винительный падеж (Akkusativ)».
Reply with exactly one JSON object of the shape asked, nothing else.`;

const GLOSS = `"gl": each word of that German as written there (without punctuation) → its short Russian meaning there; only ich, du, Sie, und, ist and the like may be left out.`;

const CHECK_RULES = `Check the learner's German.
- Besides the rule above, a mistake is only grammar: word order, verb forms, cases, articles, endings, spelling of German words. Ignore punctuation and capital letters.
- Word choice and content are never mistakes: never correct what the learner says (meaning, a foreign or non-A1 word).
- ok is true exactly when mistakes is empty.
- fixed: the learner's sentence with only the mistakes fixed. Never restyle a correct sentence.
- What would only sound better (Sie instead of du, "gerne", a fuller sentence) is a tip, never a mistake.
- Each mistake: "was" the learner's wrong words with enough neighbouring words to be unambiguous in the sentence (e.g. "für der Tisch", not "der"), "fix" the same words corrected ("für den Tisch"), "why" a short explanation in Russian, "kind" "content" for a question without the card's word or no question, or an answer clearly about something else, else "grammar".
- "table" only for a mistake in a form: a case or ending (also of a possessive or adjective), an article, or a verb's person form; never for word order, a missing word or anything else. Its kind matches the mistake (a case: that word's cases; a verb: that verb's persons; an article: the article's forms). It shows the forms of the learner's word itself: first column the case or person, then the form (more columns for gender or number if needed), the right form among the rows; at least 2 columns, at most 4 rows; head cells are Russian or German grammar terms. E.g. "Ihren Eltern" → "Ihre Eltern": {"head":["Падеж","Ihr- (мн. ч.)"],"rows":[["Nominativ","Ihre"],["Akkusativ","Ihre"],["Dativ","Ihren"]]}.
- tips: at most 2, only about this sentence and only when really useful; an empty list is normal and preferred. Never generic advice, never a tip the sentence already follows, never an example unrelated to the card, never about punctuation or capital letters, never the natural version below. "ru" the tip in Russian, "de" a German example.
- "ru" of fixed (and of reply): its Russian translation.
- natural: how a native speaker would naturally say the same thing, still A1 and short: "de", "ru" its Russian translation, and ${GLOSS} Only when it differs from fixed in more than punctuation or capital letters and is really more idiomatic; otherwise null. Never a mistake: it never changes ok.`;

const CHECKED_JSON = `{"ok":true,"fixed":"…","ru":"перевод fixed","mistakes":[{"was":"…","fix":"…","why":"объяснение по-русски","kind":"grammar","table":{"head":["…","…"],"rows":[["…","…"]]}}],"tips":[{"ru":"совет по-русски","de":"…"}],"natural":{"de":"…","ru":"перевод natural","gl":{"Wort":"слово"}}`;

// The AI's fresh check only: a tip without a Cyrillic letter (not in Russian), a table of fewer than 2 columns and a
// `natural` that is `fixed` but for case and punctuation are dropped. Not in `checkedOf`, which also checks stored
// entries and backups unchanged; a "why" not in Russian is kept (a retry costs tokens).
export function freshChecked(c: Checked | null): Checked | null {
  if (!c) return null;
  const { natural, ...rest } = c;
  const same = (a: string, b: string): boolean => words(a).join(" ") === words(b).join(" ");
  return {
    ...rest,
    mistakes: c.mistakes.map(({ table, ...m }) => (table && table.head.length >= 2 ? { ...m, table } : m)),
    tips: c.tips.filter((t) => /\p{Script=Cyrillic}/u.test(t.ru)),
    ...(natural && !same(natural.de, c.fixed) ? { natural } : {}),
  };
}

const card = (topic: Topic, word: string): string => `Topic: ${topic.de}. Word: ${word}.`;

// The AI asks: one question with the word.
export function questionTask(topic: Topic, word: string): AiTask<DeRu> {
  return {
    system: SYSTEM,
    user: `${card(topic, word)}
Ask the learner one short question with the word, as the exam partner would.
${GLOSS}
JSON: {"de":"the question","ru":"перевод вопроса","gl":{"Wort":"слово"}}`,
    kind: "question",
    check: deRuOf,
  };
}

// The learner asked: the check of the question and the AI's short answer to it.
export function askCheckTask(topic: Topic, word: string, mine: string): AiTask<Checked> {
  return {
    system: SYSTEM,
    user: `${card(topic, word)}
The learner had to ask a question with the word. A sentence that is no question is a mistake. The question must contain the word (any form: plural, case, compound); without it, it is a mistake: "was" the question, "fix" a question with the word, "why" in Russian.
${CHECK_RULES}
- natural keeps the card's word (e.g. Preis: "Wie hoch ist der Preis für den Tisch?", not "Was kostet der Tisch?").
- reply: a short answer to the learner's question, with its translation. In reply, ${GLOSS}
Learner: ${JSON.stringify(mine)}
JSON: ${CHECKED_JSON},"reply":{"de":"…","ru":"перевод ответа","gl":{"Wort":"слово"}}}`,
    kind: "ask",
    learner: mine,
    check: (v, why) => freshChecked(checkedOf(v, "ask", mine, why)),
  };
}

// The AI asked `q`: the check of the learner's answer.
export function answerCheckTask(topic: Topic, word: string, q: DeRu, mine: string): AiTask<Checked> {
  return {
    system: SYSTEM,
    user: `${card(topic, word)}
The partner asked: ${JSON.stringify(q.de)}
The learner answered. The answer need not use the card's word: any answer that fits the question is right, also "Nein, …", whatever it says. Only an answer clearly about something else is a mistake. Never a tip about using the card's word.
${CHECK_RULES}
Learner: ${JSON.stringify(mine)}
JSON: ${CHECKED_JSON}}`,
    kind: "answer",
    learner: mine,
    check: (v, why) => freshChecked(checkedOf(v, "answer", mine, why)),
  };
}

/* ---------------- the learner's sentence marked ---------------- */

// A piece of the learner's sentence: its own text, or its words that `fixed` changes (`was`, empty for a missing
// word) with what `fixed` has instead.
export type MineSeg = { text: string } | { was: string; fix: string };
// The learner's sentence as the result shows it: `mark` "ok" (right: all green), "warn" (only content mistakes: all
// orange) or null (grammar mistakes: the changes inline, the rest in plain ink).
export interface MineLine {
  mark: "ok" | "warn" | null;
  segs: MineSeg[];
}

const EDGE = /^\p{P}+|\p{P}+$/gu;
interface Word {
  text: string;
  key: string; // compared: lower case, without punctuation (never a mistake)
  a: number; // the word without its edge punctuation in the sentence: [a, b)
  b: number;
}
function wordsAt(s: string): Word[] {
  return [...s.matchAll(/\S+/g)]
    .map((m) => {
      const lead = /^\p{P}*/u.exec(m[0])![0].length;
      const trail = /\p{P}*$/u.exec(m[0].slice(lead))![0].length;
      const a = m.index + lead;
      return { text: m[0], key: m[0].toLowerCase().replace(/\p{P}/gu, ""), a, b: m.index + m[0].length - trail };
    })
    .filter((w) => w.key);
}
const words = (s: string): string[] => wordsAt(s).map((w) => w.key);

// The changes from the learner's sentence to `fixed`, word by word (the longest common subsequence of the keys): each
// run of changed words between two kept ones is one pair, the learner's words as written; a missing word is a pair
// with an empty `was` after the kept word before it. No changes: one text, the sentence.
export function diffMine(mine: string, fixed: string): MineSeg[] {
  const x = wordsAt(mine);
  const y = wordsAt(fixed);
  const L = Array.from({ length: x.length + 1 }, () => new Array<number>(y.length + 1).fill(0));
  for (let i = x.length - 1; i >= 0; i--)
    for (let j = y.length - 1; j >= 0; j--)
      L[i]![j] = x[i]!.key === y[j]!.key ? L[i + 1]![j + 1]! + 1 : Math.max(L[i + 1]![j]!, L[i]![j + 1]!);
  const segs: MineSeg[] = [];
  const text = (t: string): void => {
    const last = segs[segs.length - 1];
    if (!t) return;
    if (last && "text" in last) last.text += t;
    else segs.push({ text: t });
  };
  let at = 0; // the sentence is drawn up to here
  let after = 0; // the end of the last kept word: where a missing word goes
  let i = 0;
  let j = 0;
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i]!.key === y[j]!.key) {
      after = x[i]!.b;
      i++;
      j++;
      continue;
    }
    const i0 = i;
    const j0 = j;
    while ((i < x.length || j < y.length) && !(i < x.length && j < y.length && x[i]!.key === y[j]!.key))
      if (j >= y.length || (i < x.length && L[i + 1]![j]! >= L[i]![j + 1]!)) i++;
      else j++;
    const fix = y
      .slice(j0, j)
      .map((w) => w.text)
      .join(" ")
      .replace(EDGE, "");
    if (i > i0) {
      text(mine.slice(at, x[i0]!.a));
      segs.push({ was: mine.slice(x[i0]!.a, x[i - 1]!.b), fix });
      at = x[i - 1]!.b;
    } else if (fix) {
      text(mine.slice(at, after) + (after ? " " : ""));
      segs.push({ was: "", fix });
      if (!after) text(" ");
      at = after;
    }
  }
  text(mine.slice(at));
  return segs.length ? segs : [{ text: mine }];
}

// Green without mistakes, orange with only content ones; with a grammar mistake the changes `fixed` makes inline.
export function markMine(mine: string, c: Checked): MineLine {
  const plain = [{ text: mine }];
  if (!c.mistakes.length) return { mark: "ok", segs: plain };
  if (c.mistakes.every((m) => m.kind === "content")) return { mark: "warn", segs: plain };
  return { mark: null, segs: diffMine(mine, c.fixed) };
}

/* ---------------- the history and the days ---------------- */

// A card done: the entry first in the history (the oldest beyond HISTORY_MAX dropped), the day counted, the turn
// passed on.
export function addEntry(sp: Speak, entry: Entry, day: string): void {
  sp.history = [entry, ...sp.history].slice(0, HISTORY_MAX);
  const d = sp.days[day] ?? { n: 0, ok: 0 };
  sp.days[day] = { n: d.n + 1, ok: d.ok + (entry.result.ok ? 1 : 0) };
  sp.turn++;
}

// The days the statistics show: at least STATS_MIN cards, the newest STATS_DAYS of them, newest first.
export function shownDays(days: Record<string, SpeakDay>): { day: string; n: number; ok: number; wrong: number }[] {
  return Object.entries(days)
    .filter(([, d]) => d.n >= STATS_MIN)
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .slice(0, STATS_DAYS)
    .map(([day, d]) => ({ day, n: d.n, ok: d.ok, wrong: d.n - d.ok }));
}

/* ---------------- the stored part ---------------- */

const isCount = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
export const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export const dayOk = (v: unknown): v is SpeakDay =>
  isObj(v) && Object.keys(v).length === 2 && isCount(v.n) && isCount(v.ok) && v.ok <= v.n;

// An entry as stored: its fields, and a result that passes the check of its mode unchanged.
export function entryOk(v: unknown): v is Entry {
  if (!isObj(v) || typeof v.id !== "string" || !isCount(v.at) || !isText(v.topic) || !isText(v.word)) return false;
  if ((v.mode !== "ask" && v.mode !== "answer") || typeof v.mine !== "string") return false;
  const keys = ["id", "at", "topic", "word", "mode", "mine", "result", ...(v.mode === "answer" ? ["q"] : [])];
  if (Object.keys(v).length !== keys.length || !keys.every((k) => k in v)) return false;
  if (v.mode === "answer" && !deRuOf(v.q)) return false;
  const checked = checkedOf(v.result, v.mode, v.mine);
  return !!checked && JSON.stringify(checked) === JSON.stringify(v.result);
}

// The stored part as the app holds it, whatever storage gave: a field that is no object, a bad entry or day, is
// dropped.
export function speakOf(v: unknown): Speak {
  if (!isObj(v)) return emptySpeak();
  return {
    turn: isCount(v.turn) ? v.turn : 0,
    history: Array.isArray(v.history) ? (v.history as unknown[]).filter(entryOk).slice(0, HISTORY_MAX) : [],
    days: isObj(v.days)
      ? (Object.fromEntries(Object.entries(v.days).filter(([d, x]) => DAY_RE.test(d) && dayOk(x))) as Speak["days"])
      : {},
  };
}
