// Everything the app remembers lives in localStorage on this device, under one prefix.
// Keys: settings, learn ({ tick, last, progress }: the engine state, see engine.js), days (stats.js).
import { LANGS } from "./i18n.js";

const NS = "da1:v1:";
export const APP_ID = "deutsch-a1";
export const FORMAT = 1;

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(NS + key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    if (value == null) localStorage.removeItem(NS + key);
    else localStorage.setItem(NS + key, JSON.stringify(value));
  } catch {
    /* storage full or blocked: the app keeps working for this visit */
  }
}

// sets: set id -> on/off chosen by the user; a set without an entry uses its "default" from data/sets.json.
export const DEFAULT_SETTINGS = { lang: "ru", sets: {}, articles: true, autoplay: false, theme: "system" };
const emptyLearn = () => ({ tick: 0, last: null, progress: {} });

export const S = {
  settings: Object.assign({}, DEFAULT_SETTINGS, read("settings", {})),
  learn: Object.assign(emptyLearn(), read("learn", {})),
  days: read("days", {}),
};

export function save(...keys) {
  for (const k of keys) write(k, S[k]);
}

export function exportData(now = new Date()) {
  return {
    app: APP_ID,
    format: FORMAT,
    exported: now.toISOString(),
    settings: S.settings,
    learn: S.learn,
    days: S.days,
  };
}

// Replaces everything with an exported file, or changes nothing and returns its problems.
export function importData(obj, knownIds, knownSets) {
  const problems = checkBackup(obj, knownIds, knownSets);
  if (problems.length) return problems;
  S.settings = Object.assign({}, DEFAULT_SETTINGS, obj.settings);
  S.learn = obj.learn;
  S.days = obj.days;
  save("settings", "learn", "days");
  return [];
}

export function resetProgress() {
  S.learn = emptyLearn();
  S.days = {};
  save("learn", "days");
}

/* ---------------- strict check of an export file ---------------- */

const TOP_KEYS = ["app", "format", "exported", "settings", "learn", "days"];
const SETTING_KEYS = Object.keys(DEFAULT_SETTINGS);
const WORD_KEYS = ["s", "f", "at", "p", "iv", "due", "clean", "n", "w", "t"];
const DAY_KEYS = ["ms", "ex", "ok", "new", "learned", "reviewed"];
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const THEMES = ["system", "light", "dark"];

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isCount = (v) => Number.isInteger(v) && v >= 0;
const isTime = (v) => Number.isFinite(v) && v >= 0;
const between = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const sameKeys = (obj, keys) => Object.keys(obj).length === keys.length && keys.every((k) => k in obj);
const unknownKeys = (obj, allowed) => Object.keys(obj).filter((k) => !allowed.includes(k));

function wordOk(e) {
  return (
    isObj(e) &&
    sameKeys(e, WORD_KEYS) &&
    between(e.s, 0, 5) &&
    isCount(e.f) &&
    Number.isInteger(e.at) &&
    between(e.p, 0, 3) &&
    between(e.iv, 0, 5) &&
    (e.due === null || (typeof e.due === "string" && DAY.test(e.due))) &&
    typeof e.clean === "boolean" &&
    isCount(e.n) &&
    isCount(e.w) &&
    e.w <= e.n &&
    isTime(e.t)
  );
}

// knownIds: the word ids of the app (anything with .has); knownSets: the set ids (array).
// Returns the problems; an empty list means the file is valid.
export function checkBackup(obj, knownIds, knownSets) {
  const problems = [];
  const bad = (msg) => problems.push(msg);
  if (!isObj(obj)) return ["not a JSON object"];
  if (obj.app !== APP_ID) bad(`app is not ${APP_ID}`);
  if (obj.format !== FORMAT) bad(`unknown format ${obj.format}`);
  if (typeof obj.exported !== "string") bad("exported is not a date string");
  for (const k of unknownKeys(obj, TOP_KEYS)) bad(`unknown key ${k}`);

  const s = obj.settings;
  if (!isObj(s)) bad("settings is not an object");
  else {
    for (const k of unknownKeys(s, SETTING_KEYS)) bad(`unknown setting ${k}`);
    if ("lang" in s && !Object.hasOwn(LANGS, s.lang)) bad(`unknown language ${s.lang}`);
    if ("theme" in s && !THEMES.includes(s.theme)) bad(`unknown theme ${s.theme}`);
    for (const k of ["articles", "autoplay"]) if (k in s && typeof s[k] !== "boolean") bad(`${k} is not true/false`);
    if ("sets" in s) {
      if (!isObj(s.sets)) bad("sets is not an object");
      else
        for (const [id, on] of Object.entries(s.sets)) {
          if (!knownSets.includes(id)) bad(`unknown set ${id}`);
          else if (typeof on !== "boolean") bad(`set ${id} is not true/false`);
        }
    }
  }

  const L = obj.learn;
  if (!isObj(L) || !sameKeys(L, ["tick", "last", "progress"])) bad("learn is malformed");
  else {
    if (!isCount(L.tick)) bad("tick is not a count");
    if (L.last !== null && !knownIds.has(L.last)) bad(`last: unknown word ${L.last}`);
    if (!isObj(L.progress)) bad("progress is not an object");
    else
      for (const [id, e] of Object.entries(L.progress)) {
        if (!knownIds.has(id)) bad(`progress: unknown word ${id}`);
        else if (!wordOk(e)) bad(`progress ${id} is malformed`);
      }
  }

  if (!isObj(obj.days)) bad("days is not an object");
  else
    for (const [day, d] of Object.entries(obj.days)) {
      if (!DAY.test(day)) bad(`days: ${day} is not a day`);
      else if (!isObj(d) || !sameKeys(d, DAY_KEYS) || !DAY_KEYS.every((k) => isCount(d[k])) || d.ok > d.ex)
        bad(`day ${day} is malformed`);
    }
  return problems;
}
