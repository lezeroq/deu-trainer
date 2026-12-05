// Text made from the app's codes and values (Decision 6 of the phase-5 plan): each helper writes the string app.js
// writes at the same call site, through src/i18n/ (no Svelte, so the Node tests import it). Markup calls them with
// view values, so they run again at every change, after the shell has set the language (i18n.svelte.ts).
import type { Counts } from "../app/catalog.ts";
import type { Toast } from "../app/codes.ts";
import * as SE from "../domain/sets.ts";
import type { Title } from "../domain/types.ts";
import { getLang, hasKey, t, tn } from "../i18n/i18n.ts";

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
