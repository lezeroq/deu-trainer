// Text made from the app's codes and values (Decision 6 of the phase-5 plan): each helper writes the string app.js
// writes at the same call site, through src/i18n/ (no Svelte, so the Node tests import it). Markup calls them with
// view values, so they run again at every change, after the shell has set the language (i18n.svelte.ts).
import type { Counts } from "../app/catalog.ts";
import type { NoteCode, SheetHead, SheetNote, Toast } from "../app/codes.ts";
import type { Badge } from "../app/feedback.ts";
import type { Status } from "../app/words.ts";
import * as F from "../domain/forms.ts";
import * as SE from "../domain/sets.ts";
import type { Slot, Title, Word } from "../domain/types.ts";
import { fmtDay, getLang, hasKey, t, tn } from "../i18n/i18n.ts";

// A set's or a group's title in the interface language (app.js's titleOf; setTitle passes the id as `fallback`).
export const titleOf = (title: Title, fallback: string): string => SE.titleText(title, getLang(), fallback);

// The toast's message (app.js's toast(msg) at each call site): "I know this" counts the word's rest in days; the
// ?debug level buttons write "<id> → Уровень <label>".
export function toastText(m: Toast): string {
  switch (m.code) {
    case "known.toast":
      return t(m.code, { word: m.word, days: tn("days", m.days) });
    case "card.reset.toast":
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

// A set's learned words on home: learned and mastered of all (app.js's learnedOf).
export const learnedOf = (c: Counts): string => t("home.setLearned", { n: c.learned + c.mastered, total: c.total });

// A drill topic's name ("drill.<topic id>"); as t, the key itself when there is none.
export function drillName(id: string): string {
  const key = `drill.${id}`;
  return hasKey(key) ? t(key) : key;
}

// A topic's line on the Drills screen (app.js's viewDrills): the words it covers, and the items last answered wrong.
export const drillTopicText = (s: { words: number; missed: number }): string =>
  [tn("words", s.words)].concat(s.missed ? [t("drills.missed", { n: s.missed })] : []).join(" · ");

// The note under an exercise (app.js's ex.note, written with t where it was set).
export const noteText = (n: NoteCode): string => t(n);

// The badge over an exercise (app.js's badge): a drill's topic, the article exercise, RANDOM with the level, or the
// level with the name of its exercise.
export function badgeText(b: Badge): string {
  if (b.kind === "drill") return drillName(b.topic);
  if (b.kind === "art") return t("level.art");
  const num = t("level.badge", { n: b.n });
  return b.random ? `${t("level.random")} · ${num}` : `${num} · ${t(`level.${b.name}`)}`;
}

// The head of the feedback sheet (feedbackHTML, sittingFeedbackHTML).
export const sheetHeadText = (h: SheetHead): string => t(h);

// A note of the feedback sheet: a word just learned counts its rest in days.
export const sheetNoteText = (n: SheetNote): string =>
  n.code === "fb.completed" ? t(n.code, { days: tn("days", n.days) }) : t(n.code);

// A person of a sitting, on its chip and before the gap of the slot prompt (app.js's F.SLOT_LABEL): "er/sie/es".
export const slotLabel = (s: Slot): string => F.SLOT_LABEL[s];

// The infinitive after the gap of the slot prompt (slotPrompt): "(sein)".
export const infinitiveText = (w: Word): string => `(${w.w})`;

// The name of gap `i` of a verb's `n` gaps: two by number, one as the form of the verb (the fs case's field).
export const gapLabel = (i: number, n: number): string =>
  n > 1 ? t("ex.forms.gapInput", { n: i + 1 }) : t("ex.forms.input");

// The name of a verb sentence's bulb at `stage` (formsHintBlock): the translation first where there is one, then
// the verb, then used up.
export function formsHintLabel(stage: number, translated: boolean): string {
  const stages = translated ? 2 : 1;
  const st = Math.min(stage, stages);
  return t(st >= stages ? "hint.used" : translated && st === 0 ? "hint.label" : "hint.verb");
}

// The quiet marker after a verb's infinitive where no table of forms says it (app.js's wordHead with `reg`): a
// regular verb "(прав.)", a vowel-change verb its pattern, any other word nothing.
export function verbTag(w: Word): string {
  if (F.isFormsWord(w) && !w.irr.length) return t("forms.reg");
  return w.vc ? t("forms.vowel", { pattern: w.vc.pattern }) : "";
}

// A word's state on its card (app.js's statusText): new; resting until its day, mastered or learned; at a level,
// "learned" first when it was learned and is back at its review stage.
export function statusText(s: Status): string {
  if (s.kind === "new") return t("status.new");
  if (s.kind === "resting")
    return `${t(s.mastered ? "status.mastered" : "status.learned")} · ${t("status.resting", { date: fmtDay(s.due, { day: "numeric", month: "long" }) })}`;
  const level = t("status.learning", { level: s.level });
  return s.learned ? `${t("status.learned")} · ${level}` : level;
}

// A part of speech by its name ("pos.<pos>"), else as the set file writes it (app.js's posText).
export function posText(pos: string): string {
  const key = `pos.${pos}`;
  return hasKey(key) ? t(key) : pos;
}
