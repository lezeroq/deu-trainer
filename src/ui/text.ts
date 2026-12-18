// Text made from the app's codes and values (Decision 6 of the phase-5 plan): each helper writes one string,
// through src/i18n/ (no Svelte, so the Node tests import it). Markup calls them with
// view values, so they run again at every change, after the shell has set the language (i18n.svelte.ts).
import type { Counts } from "../app/catalog.ts";
import type { NoteCode, SetsMessage, SheetHead, SheetNote, Toast } from "../app/codes.ts";
import type { Badge } from "../app/feedback.ts";
import type { SetBlock, Source } from "../app/sets.ts";
import type { StatsView } from "../app/statistics.ts";
import type { Status } from "../app/words.ts";
import type { AiCode } from "../domain/ai.ts";
import * as F from "../domain/forms.ts";
import * as SE from "../domain/sets.ts";
import type { Problem, SetDiff } from "../domain/sets.ts";
import type { Slot, Title, Word } from "../domain/types.ts";
import { drillKey, fmtDay, fmtDuration, getLang, hasKey, LANGS, t, tn } from "../i18n/i18n.ts";
import type { Key, Vars } from "../i18n/i18n.ts";

// A set's or a group's title in the interface language.
export const titleOf = (title: Title, fallback: string): string => SE.titleText(title, getLang(), fallback);

// A sentence card's text in a toast, in the language's quotes ("«Ich habe es eilig.»: выучено…"); a word as it is.
const quoted = (word: string, sentence: boolean | undefined): string => (sentence ? t("quoted", { text: word }) : word);

// The toast's message: "I know this" counts the word's rest in days; the
// ?debug level buttons write "<id> → Уровень <label>".
export function toastText(m: Toast): string {
  switch (m.code) {
    case "known.toast":
      return t(m.code, { word: quoted(m.word, m.sentence), days: tn("days", m.days) });
    case "card.reset.toast":
      return t(m.code, { word: quoted(m.word, m.sentence) });
    case "peek.none":
      return t(m.code, { word: m.word });
    case "set.import.sets":
      return t(m.code, { n: m.n });
    case "sets.saveFail":
      return t(m.code, { why: m.why });
    case "level.badge":
      return `${m.id} → ${t(m.code, { n: m.label })}`;
    default:
      return t(m.code);
  }
}

// A set's learned words on home: learned and mastered of all.
export const learnedOf = (c: Counts): string => t("home.setLearned", { n: c.learned + c.mastered, total: c.total });

// A drill topic's name ("drill.<topic id>"); as t, the key itself when there is none.
export function drillName(id: string): string {
  const key = drillKey(id);
  return hasKey(key) ? t(key) : key;
}

// The name of Home's practice of a topic (DESIGN 24): "today.practice.<id>", else the topic's name.
export function practiceName(id: string): string {
  const key = `today.practice.${id}`;
  return hasKey(key) ? t(key) : drillName(id);
}

// A skill over the last seven days (DESIGN 24): "17 из 25 · 68%", or the counts alone while it has no accuracy.
export const skillText = (s: { attempts: number; correct: number; pct: number | null }): string =>
  s.pct === null
    ? t("today.counts", { ok: s.correct, n: s.attempts })
    : t("today.row", { ok: s.correct, n: s.attempts, pct: s.pct });

// The Drills button's line: the open topics, then speaking practice, which is always there ("Артикли · … · Разговорная…").
export const drillsLine = (ids: string[]): string => [...ids.map(drillName), t("drills.speak")].join(" · ");

// A topic's line on the Drills screen: the words it covers, and the items last answered wrong.
export const drillTopicText = (s: { words: number; missed: number }): string =>
  [tn("words", s.words)].concat(s.missed ? [t("drills.missed", { n: s.missed })] : []).join(" · ");

// The note under an exercise.
export const noteText = (n: NoteCode): string => t(n);

// The badge over an exercise: a drill's topic, the article exercise, RANDOM with the level, or the level with the name
// of its exercise.
export function badgeText(b: Badge): string {
  if (b.kind === "drill") return drillName(b.topic);
  if (b.kind === "art") return t("level.art");
  const num = t("level.badge", { n: b.n });
  return b.random ? `${t("level.random")} · ${num}` : `${num} · ${t(`level.${b.name}`)}`;
}

// The head of the feedback sheet (feedbackHTML, sittingFeedbackHTML).
export const sheetHeadText = (h: SheetHead): string => t(h);

// A note of the feedback sheet: a word or sentence just learned counts its rest in days; a forgiven article names
// the whole word (DESIGN 20).
export const sheetNoteText = (n: SheetNote): string =>
  n.code === "fb.completed" || n.code === "fb.sentenceCompleted"
    ? t(n.code, { days: tn("days", n.days) })
    : n.code === "fb.article"
      ? t(n.code, { word: n.word })
      : t(n.code);

// A text with German in its placeholder `{name}` (the word of the note `fb.article`): the text before and after it,
// so ui puts the German in its own element with lang="de".
export function textAround(key: Key, name: string, vars: Vars = {}): [string, string] {
  const mark = "\u0000";
  const [pre = "", post = ""] = t(key, { ...vars, [name]: mark }).split(mark);
  return [pre, post];
}

// A person of a sitting, on its chip and before the gap of the slot prompt: "er/sie/es".
export const slotLabel = (s: Slot): string => F.SLOT_LABEL[s];

// The infinitive of a verb: a past card's is its present card's (DESIGN 16.1), any other word's its own.
export const infinitiveOf = (w: Word): string => w.of?.w ?? w.w;

// The infinitive after the gap of the slot prompt (slotPrompt): "(sein)"; a past card's Präteritum "(kommen, Prät.)"
// (DESIGN 16.2).
export const infinitiveText = (w: Word): string =>
  F.isPast(w) ? t("forms.pretOf", { inf: infinitiveOf(w) }) : `(${w.w})`;

// A head line in its parts, each kept whole on a line (`.wpart`): a past card's two forms with the dot after the
// first ("kam ·", "ist gekommen"), any other word's head as it is.
export const headParts = (head: string): string[] =>
  head.split(" · ").map((p, i, all) => (i < all.length - 1 ? `${p} ·` : p));

// What a past card's levels 1–4 ask (DESIGN 16.2): "kommen → Präteritum", "kommen → Perfekt".
export const pastPrompt = (w: Word, tense: F.Tense): string =>
  t(tense === "pret" ? "ex.past.pret" : "ex.past.perf", { inf: infinitiveOf(w) });

// The name of gap `i` of a verb's `n` gaps: two by number, one as the form of the verb (the fs case's field).
export const gapLabel = (i: number, n: number): string =>
  n > 1 ? t("ex.forms.gapInput", { n: i + 1 }) : t("ex.forms.input");

// A verb sentence's bulb (formsHintBlock, DESIGN 11.2 and 18) with the translation open (`tr`) or not and the
// infinitive shown (`inf`) or not. With a translation: the first stage is the translation, the second the
// infinitive, and after that the bulb opens and closes the translation; it is on (`pressed`) while the translation
// is open, and its name is what the next tap shows (the verb while the translation is open alone). Without one: its
// one stage is the infinitive, and then it is used up.
export function formsBulb(
  translated: boolean,
  tr: boolean,
  inf: boolean,
): { pressed: boolean; used: boolean; label: string } {
  if (!translated) return { pressed: inf, used: inf, label: t(inf ? "hint.used" : "hint.verb") };
  return { pressed: tr, used: false, label: t(tr && !inf ? "hint.verb" : "hint.label") };
}

// The quiet marker after a verb's infinitive where no table of forms says it: a regular verb "(прав.)", a vowel-change
// verb its pattern, any other word nothing.
export function verbTag(w: Word): string {
  if (F.isFormsWord(w) && !w.irr.length) return t("forms.reg");
  return w.vc ? t("forms.vowel", { pattern: w.vc.pattern }) : "";
}

// A word's state on its card: new; resting until its day, mastered or learned; at a level, "learned" first when it was
// learned and is back at its review stage.
export function statusText(s: Status): string {
  if (s.kind === "new") return t("status.new");
  if (s.kind === "resting")
    return `${t(s.mastered ? "status.mastered" : "status.learned")} · ${t("status.resting", { date: fmtDay(s.due, { day: "numeric", month: "long" }) })}`;
  const level = t("status.learning", { level: s.level });
  return s.learned ? `${t("status.learned")} · ${level}` : level;
}

// Today's accuracy on the statistics: the right answers in percent, "–" without an exercise.
export const accuracyText = (acc: number | null): string => (acc === null ? "–" : `${acc}%`);

// The note under the calendar (viewStats): the picked day's numbers, "no practice" for a day without any, or the
// hint while no day is picked.
export function calendarNoteText(sel: StatsView["selected"]): string {
  if (!sel) return t("stats.calendar.hint");
  const date = fmtDay(sel.day);
  const d = sel.stats;
  return d
    ? t("stats.calendar.day", {
        date,
        time: fmtDuration(d.timeMs),
        ex: d.exercises,
        learned: d.learned,
        reviewed: d.reviewed,
      })
    : t("stats.calendar.empty", { date });
}

// The label under a level's bar on the statistics (viewStats): the level, the last bar "5/5a".
export const levelBarText = (i: number): string => (i === 5 ? "5/5a" : String(i));

// A part of speech by its name ("pos.<pos>"), else as the set file writes it.
export function posText(pos: string): string {
  const key = `pos.${pos}`;
  return hasKey(key) ? t(key) : pos;
}

// Where a set comes from: built in, a link's host, a file's name.
export function sourceText(s: Source): string {
  if (s.kind === "builtin") return t("sets.builtin");
  return s.kind === "link" ? t("sets.fromLink", { host: s.host }) : t("sets.fromFile", { name: s.name });
}

// The line under a set's title on Sets (setBlock): its learned words and where it comes from; only where it comes
// from when its file has problems; the size of a built-in set still loading.
export function setLineText(line: SetBlock["line"]): string {
  if (line.kind === "loaded") return `${learnedOf(line.counts)} · ${sourceText(line.source)}`;
  if (line.kind === "problems") return sourceText(line.source);
  return `${tn("words", line.count)} · ${t("sets.waiting")}`;
}

// A problem of a set file ("setErr.<code>" with the problem's details).
export const problemText = (p: Problem): string => t(`setErr.${p.code}` as Key, p);

// What an update changed ("+100 слов, 1 новая группа"); null when nothing did.
export function changesText(d: SetDiff): string | null {
  if (d.same) return null;
  const parts: string[] = [];
  if (d.added) parts.push("+" + tn("words", d.added));
  if (d.removed) parts.push("−" + tn("words", d.removed));
  if (d.changed) parts.push(tn("changedWords", d.changed));
  if (d.groupsAdded) parts.push(tn("newGroups", d.groupsAdded));
  if (d.groupsRemoved) parts.push(tn("goneGroups", d.groupsRemoved));
  if (!parts.length) parts.push(t("sets.change.other"));
  return parts.join(", ");
}

// The message on Sets after an add, an update or a delete: its text and, for a file that did not load, its problems or
// the browser's error.
export function setsMessageText(m: SetsMessage): { text: string; list: string[] } {
  const only = (text: string): { text: string; list: string[] } => ({ text, list: [] });
  switch (m.code) {
    case "sets.bad":
      return { text: t(m.code), list: [...m.problems.map(problemText), ...m.errors] };
    case "sets.otherId":
      return only(t(m.code, { id: m.id, want: m.want }));
    case "sets.builtinId":
      return only(t(m.code, { id: m.id }));
    case "sets.saveFail":
      return only(t(m.code, { why: m.why }));
    case "sets.fetchFail":
      return only(t(m.code, { url: m.url, why: m.why }));
    case "sets.added": {
      const words = `${tn("words", m.words)}, ${tn("groups", m.groups)}`;
      return only(t(m.code, { title: titleOf(m.set.title, m.set.id), words }));
    }
    case "sets.updated": {
      const title = titleOf(m.set.title, m.set.id);
      const ch = changesText(m.changes);
      return only(ch ? t(m.code, { title, changes: ch }) : t("sets.same", { title }));
    }
    case "sets.same":
      return only(t(m.code, { title: titleOf(m.set.title, m.set.id) }));
    default:
      return only(t(m.code));
  }
}

// The AI's failure (DESIGN 23.5): its code's text; a limit with a known wait says the minutes.
export const aiErrorText = (code: AiCode, retryAfter: number | null = null): string =>
  code === "ai.limit" && retryAfter ? t("ai.limit.wait", { n: Math.ceil(retryAfter / 60) }) : t(code);

// A count of tokens short: 12345 → "12k".
export const kText = (n: number): string => (n < 1000 ? String(n) : `${Math.round(n / 1000)}k`);

// When a speaking entry was checked: "16 дек., 14:05".
export const atText = (at: number): string =>
  new Date(at).toLocaleString(LANGS[getLang()].locale, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
