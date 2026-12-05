// The interface language as Svelte state (Decision 5 of the phase-5 plan): src/i18n/ keeps it in a module variable
// that Svelte cannot see, so markup calls these wrappers, which read `lang` first; a change of language then draws
// every text again. App calls setLanguage from its shell subscription, before any view computes.
import * as I from "../i18n/i18n.ts";
import type { Key, PluralKey, Vars } from "../i18n/i18n.ts";

let lang = $state.raw<unknown>(I.getLang());

// The stored setting as it is (app.js's applyLang): an unknown language is Russian.
export function setLanguage(l: unknown): void {
  I.setLang(l as string);
  lang = I.getLang();
}

// Reads the language, so the caller depends on it.
const reads = (): unknown => lang;

export function t(key: Key, vars?: Vars): string {
  reads();
  return I.t(key, vars);
}

export function tn(key: PluralKey, n: number, vars?: Vars): string {
  reads();
  return I.tn(key, n, vars);
}

export function fmtNumber(n: number, digits?: number): string {
  reads();
  return I.fmtNumber(n, digits);
}

export function fmtDay(day: string, opts?: Intl.DateTimeFormatOptions): string {
  reads();
  return I.fmtDay(day, opts);
}

export function fmtDuration(ms: number, short?: boolean): string {
  reads();
  return I.fmtDuration(ms, short);
}
