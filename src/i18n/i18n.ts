// Interface text. The German words and sentences are never translated; Russian glosses come from the data.
//
// Interface languages in picker order: name in the language itself, locale for dates and numbers.
// Every language needs a table in STR with the same keys as Russian (src/i18n/ru.ts; the type Strings checks it).
// A value is a string with {placeholders}, or for counted things an object of plural forms
// (Intl.PluralRules categories: one / few / many / other) used through tn().
import type { Lang } from "../domain/types.ts";
import { EN } from "./en.ts";
import { RU } from "./ru.ts";
import type { Key, Plural, PluralKey, Strings } from "./ru.ts";

export type { Key, Plural, PluralKey, Strings };

export const LANGS: Record<Lang, { name: string; locale: string }> = {
  ru: { name: "Русский", locale: "ru-RU" },
  en: { name: "English", locale: "en-GB" },
};

export const STR: Record<Lang, Strings> = { ru: RU, en: EN };

// The values of a text's {placeholders}.
export type Vars = Record<string, string | number>;

let lang: Lang = "ru";
let rules = new Intl.PluralRules(LANGS.ru.locale);

export function setLang(l: string): void {
  lang = (STR as Partial<Record<string, Strings>>)[l] ? (l as Lang) : "ru";
  rules = new Intl.PluralRules(LANGS[lang].locale);
}

export const getLang = (): Lang => lang;

// Whether a string exists (for keys built from data, such as "pos." + a part of speech from a set file): the
// table's own keys, not what every object inherits ("toString", "__proto__").
export const hasKey = (key: string): key is Key => Object.hasOwn(STR.ru, key);

// The key of a drill topic's name (DESIGN 12): "drill.<topic id>", a key of the strings for every topic of TOPICS.
export const drillKey = (id: string): string => `drill.${id}`;

const fill = (s: string, vars?: Vars): string =>
  vars ? s.replace(/\{(\w+)\}/g, (m: string, k: string) => (k in vars ? String(vars[k]) : m)) : s;

export function t(key: Key, vars?: Vars): string {
  const s = STR[lang][key] ?? STR.ru[key] ?? key;
  return fill(typeof s === "string" ? s : s.other, vars);
}

// Counted text: tn("words", 5) -> "5 слов".
export function tn(key: PluralKey, n: number, vars: Vars = {}): string {
  const forms = STR[lang][key] ?? STR.ru[key];
  const s = (forms as Partial<Record<Intl.LDMLPluralRule, string>>)[rules.select(n)] ?? forms.other;
  return fill(s, { ...vars, n: fmtNumber(n) });
}

export function fmtNumber(n: number, digits = 0): string {
  return new Intl.NumberFormat(LANGS[lang].locale, { maximumFractionDigits: digits }).format(n);
}

// "YYYY-MM-DD" -> "23 ноября 2026" / "23 November 2026"
export function fmtDay(
  day: string,
  opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "long", year: "numeric" },
): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Intl.DateTimeFormat(LANGS[lang].locale, opts).format(new Date(y, m - 1, d));
}

// short: hours as a decimal number ("34,5 ч") where space is tight
export function fmtDuration(ms: number, short = false): string {
  const min = Math.floor(ms / 60000);
  if (min <= 0) return t("time.zero");
  if (short && min >= 60) return t("time.hShort", { h: fmtNumber(min / 60, 1) });
  if (min < 60) return t("time.m", { m: min });
  return t("time.h", { h: Math.floor(min / 60), m: min % 60 });
}
