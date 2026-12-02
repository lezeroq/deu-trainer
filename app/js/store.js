// Everything the app remembers lives on this device.
// localStorage, under the prefix "da1:v2:" (data of earlier versions, under "da1:v1:", is left alone and not
// read):
//   settings   { lang, sets, articles, autoplay, theme, groupsOff?, retention? }
//   learn      { tick, last, progress }: the engine state (engine.js), keyed by "<set id>:<word id>"
//   days       statistics per day (stats.js)
//   drills     the records of the drills (drills.js, DESIGN 12.4): topic id -> item key -> { n, w, d, x }
// IndexedDB (database "deu-trainer", store "sets"): the sets the owner added, { id, file, source, added, updated }.
import { LANGS } from "./i18n.js";
import { checkSet, ID_RE, isUid } from "./sets.js";
import { FORMS_REVIEW, MAX_IV, TARGETS } from "./engine.js";
import { convertLegacy } from "./legacy.js";

const NS = "da1:v2:";
// A backup under any other name is converted as progress from before publication (legacy.js): do not rename.
export const APP_ID = "deu-trainer";
export const FORMAT = 2; // backup format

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
    return true;
  } catch {
    return false; /* storage full or blocked: the app keeps working for this visit */
  }
}

// sets: set id -> on/off chosen by the user; a set without an entry uses its default (built-in sets: "default"
// of data/sets/index.json; added sets: on). groupsOff (absent until a group is switched off):
// { "<set id>:<group id>": true }, so a group that appears later in a set is on.
// retention (absent until the learner chooses one): the target of the review schedule (DESIGN 14.1), one of
// engine TARGETS; absent means engine TARGET.
export const DEFAULT_SETTINGS = { lang: "ru", sets: {}, articles: true, autoplay: false, theme: "system" };
const emptyLearn = () => ({ tick: 0, last: null, progress: {} });

export const S = {
  settings: Object.assign({}, DEFAULT_SETTINGS, read("settings", {})),
  learn: Object.assign(emptyLearn(), read("learn", {})),
  days: read("days", {}),
  drills: read("drills", null) || {},
};

// The first start (DESIGN 10.6), by content: no progress at all and no choice stored for any of the default
// built-in sets (`defaultIds`) in settings.sets. Saving the progress while the window is open (the app going to
// the background) or other settings (language, theme) does not end it; answering the window stores the choice.
export function isFirstStart(defaultIds) {
  const sets = S.settings.sets || {};
  return Object.keys(S.learn.progress || {}).length === 0 && defaultIds.every((id) => !(id in sets));
}

export function save(...keys) {
  for (const k of keys) write(k, S[k]);
}

// One-off markers of this device, outside the progress and the backups (a migration that ran, say).
export const hasMark = (name) => read("mark:" + name, null) !== null;
export const setMark = (name) => write("mark:" + name, 1);

/* ---------------- export and import ---------------- */

// addedSets: the records of the added sets ({ id, file, source, ... }).
export function exportData(addedSets = [], now = new Date()) {
  return {
    app: APP_ID,
    format: FORMAT,
    exported: now.toISOString(),
    settings: S.settings,
    learn: S.learn,
    days: S.days,
    ...(Object.keys(S.drills).length ? { drills: S.drills } : {}), // optional (DESIGN 12.4)
    sets: addedSets.map((r) => ({ id: r.id, file: r.file, source: r.source })),
  };
}

// Replaces settings, progress and statistics with a backup that passed checkBackup(). The added sets of a
// backup are stored by the caller (IndexedDB is async). A backup written under another app name holds progress
// from before the published version and is converted once (legacy.js); a backup of this app is taken as it is.
// The records of the drills come only with a backup of this app; one without them clears them.
export function applyBackup(obj) {
  S.settings = Object.assign({}, DEFAULT_SETTINGS, obj.settings);
  S.learn = obj.app === APP_ID ? obj.learn : convertLegacy(obj.learn).learn;
  S.days = obj.days;
  S.drills = (obj.app === APP_ID && obj.drills) || {};
  save("settings", "learn", "days", "drills");
}

export function resetProgress() {
  S.learn = emptyLearn();
  S.days = {};
  S.drills = {};
  save("learn", "days", "drills");
}

/* ---------------- strict check of a backup ---------------- */

const TOP_KEYS = ["app", "format", "exported", "settings", "learn", "days", "drills", "sets"];
const SETTING_KEYS = [...Object.keys(DEFAULT_SETTINGS), "groupsOff", "retention"];
const WORD_KEYS = ["s", "f", "at", "p", "iv", "due", "clean", "n", "w", "t"];
const DAY_KEYS = ["ms", "ex", "ok", "new", "learned", "reviewed"];
const DRILL_KEYS = ["n", "w", "d", "x"];
const TOPIC_RE = /^[a-z0-9-]+$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const THEMES = ["system", "light", "dark"];

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isCount = (v) => Number.isInteger(v) && v >= 0;
const isTime = (v) => Number.isFinite(v) && v >= 0;
const between = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const sameKeys = (obj, keys) => Object.keys(obj).length === keys.length && keys.every((k) => k in obj);
const unknownKeys = (obj, allowed) => Object.keys(obj).filter((k) => !allowed.includes(k));

// A word's state (engine.js). The ranges cover both paths of DESIGN 11.2: a word without forms has steps 0..5
// and review bits 0..3 in p; a forms word has steps 0..7 and, at step 7, counts right answers in p (0..1; up to
// 10 in backups of the time when ten right sentences were needed: engine.fit brings such a count down).
// Which path a word follows is in its set, which may not be present, so the check takes the wider range. Step 8
// is the last step of the version before the shorter path of DESIGN 11.2: such a backup still loads, and the
// engine places the word on its path (engine.fit).
// The memory state of DESIGN 14.2 (st, df, lr) is optional: a backup made before it has none, and the engine
// gives a learned word one when it is first read (engine.fitMemory). iv is 0..MAX_IV (1..5 before).
const MAX_STEP = FORMS_REVIEW + 1;
const MAX_P = 10;
const MEMORY_KEYS = ["st", "df", "lr"];
const memoryOk = (e) =>
  (!("st" in e) || (Number.isFinite(e.st) && e.st > 0)) &&
  (!("df" in e) || (Number.isFinite(e.df) && e.df >= 1 && e.df <= 10)) &&
  (!("lr" in e) || (typeof e.lr === "string" && DAY.test(e.lr)));
export function wordOk(e) {
  return (
    isObj(e) &&
    WORD_KEYS.every((k) => k in e) &&
    unknownKeys(e, [...WORD_KEYS, ...MEMORY_KEYS]).length === 0 &&
    memoryOk(e) &&
    between(e.s, 0, MAX_STEP) &&
    isCount(e.f) &&
    Number.isInteger(e.at) &&
    between(e.p, 0, MAX_P) &&
    between(e.iv, 0, MAX_IV) &&
    (e.due === null || (typeof e.due === "string" && DAY.test(e.due))) &&
    typeof e.clean === "boolean" &&
    isCount(e.n) &&
    isCount(e.w) &&
    e.w <= e.n &&
    isTime(e.t)
  );
}

// A record of a drill (DESIGN 12.4): written on an answer, so at least one; x = 1 only after a wrong answer.
function drillRecordOk(r) {
  return (
    isObj(r) &&
    sameKeys(r, DRILL_KEYS) &&
    isCount(r.n) &&
    r.n >= 1 &&
    isCount(r.w) &&
    r.w <= r.n &&
    typeof r.d === "string" &&
    DAY.test(r.d) &&
    (r.x === 0 || (r.x === 1 && r.w >= 1))
  );
}
// The key of an item: a progress key, for some topics plus "|" and a part of the word (forms: the slot).
const drillKeyOk = (key) => {
  const [uid, part, more] = key.split("|");
  return isUid(uid) && more === undefined && (part === undefined || TOPIC_RE.test(part));
};

function sourceOk(s) {
  if (!isObj(s)) return false;
  if (s.kind === "file") return sameKeys(s, ["kind", "name"]) && typeof s.name === "string";
  if (s.kind === "url") return sameKeys(s, ["kind", "url"]) && typeof s.url === "string" && /^https?:\/\//.test(s.url);
  return false;
}

// Checks a backup (format 2). builtinSets: the ids of the built-in sets, which a backup cannot bring. A progress
// key only has to look like "<set id>:<word id>" and a set switch like a set id, because the set may not be
// present. Returns the problems; an empty list means the file is valid.
export function checkBackup(obj, builtinSets) {
  const problems = [];
  const bad = (msg) => problems.push(msg);
  if (!isObj(obj)) return ["not a JSON object"];
  // the app's name is written on export but only its shape is checked: a backup made under the app's earlier
  // name (before it was published as APP_ID) imports too
  if (typeof obj.app !== "string" || !ID_RE.test(obj.app)) bad("app is not an app name");
  if (obj.format !== FORMAT) {
    bad(`unknown format ${obj.format}`);
    return problems;
  }
  if (typeof obj.exported !== "string") bad("exported is not a date string");
  for (const k of unknownKeys(obj, TOP_KEYS)) bad(`unknown key ${k}`);
  const setKnown = (id) => typeof id === "string" && ID_RE.test(id);

  const s = obj.settings;
  if (!isObj(s)) bad("settings is not an object");
  else {
    for (const k of unknownKeys(s, SETTING_KEYS)) bad(`unknown setting ${k}`);
    if ("lang" in s && !Object.hasOwn(LANGS, s.lang)) bad(`unknown language ${s.lang}`);
    if ("theme" in s && !THEMES.includes(s.theme)) bad(`unknown theme ${s.theme}`);
    for (const k of ["articles", "autoplay"]) if (k in s && typeof s[k] !== "boolean") bad(`${k} is not true/false`);
    if ("retention" in s && !TARGETS.includes(s.retention)) bad(`unknown retention ${s.retention}`);
    if ("sets" in s) {
      if (!isObj(s.sets)) bad("sets is not an object");
      else
        for (const [id, on] of Object.entries(s.sets)) {
          if (!setKnown(id)) bad(`unknown set ${id}`);
          else if (typeof on !== "boolean") bad(`set ${id} is not true/false`);
        }
    }
    if ("groupsOff" in s) {
      if (!isObj(s.groupsOff)) bad("groupsOff is not an object");
      else
        for (const [key, off] of Object.entries(s.groupsOff)) {
          const [set, group, more] = key.split(":");
          if (more !== undefined || !setKnown(set) || !ID_RE.test(group ?? "")) bad(`groupsOff: bad group ${key}`);
          else if (off !== true) bad(`groupsOff ${key} is not true`);
        }
    }
  }

  const L = obj.learn;
  if (!isObj(L) || !sameKeys(L, ["tick", "last", "progress"])) bad("learn is malformed");
  else {
    if (!isCount(L.tick)) bad("tick is not a count");
    if (L.last !== null && !isUid(L.last)) bad(`last: unknown word ${L.last}`);
    if (!isObj(L.progress)) bad("progress is not an object");
    else
      for (const [id, e] of Object.entries(L.progress)) {
        if (!isUid(id)) bad(`progress: unknown word ${id}`);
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

  // optional; any topic id, as a backup may come from a version that knows more topics
  if ("drills" in obj) {
    if (!isObj(obj.drills)) bad("drills is not an object");
    else
      for (const [topic, recs] of Object.entries(obj.drills)) {
        if (!TOPIC_RE.test(topic)) bad(`drills: bad topic ${topic}`);
        else if (!isObj(recs)) bad(`drills ${topic} is not an object`);
        else
          for (const [key, r] of Object.entries(recs)) {
            if (!drillKeyOk(key)) bad(`drills ${topic}: bad item ${key}`);
            else if (!drillRecordOk(r)) bad(`drills ${topic} ${key} is malformed`);
          }
      }
  }

  if (!Array.isArray(obj.sets)) bad("sets is not a list");
  else {
    const ids = new Set();
    obj.sets.forEach((r, i) => {
      if (!isObj(r) || !sameKeys(r, ["id", "file", "source"])) return bad(`sets ${i + 1} is malformed`);
      if (builtinSets.includes(r.id)) return bad(`sets ${i + 1}: ${r.id} is a built-in set`);
      if (ids.has(r.id)) return bad(`sets ${i + 1}: ${r.id} twice`);
      ids.add(r.id);
      if (!sourceOk(r.source)) bad(`sets ${i + 1}: bad source`);
      const res = checkSet(r.file);
      if (!res.set) bad(`sets ${i + 1}: the set file does not pass the check (${res.problems[0].code})`);
      else if (res.set.id !== r.id) bad(`sets ${i + 1}: id ${r.id} is not the file's id`);
    });
  }
  return problems;
}

/* ---------------- added sets in IndexedDB ---------------- */

const DB_NAME = "deu-trainer";
const DB_STORE = "sets";
let dbPromise = null;

export const dbAvailable = () => {
  try {
    return typeof indexedDB !== "undefined" && !!indexedDB;
  } catch {
    return false;
  }
};

function openDb() {
  if (!dbPromise)
    dbPromise = new Promise((resolve, reject) => {
      if (!dbAvailable()) return reject(new Error("IndexedDB is not available"));
      let req;
      try {
        req = indexedDB.open(DB_NAME, 1);
      } catch (e) {
        return reject(e);
      }
      req.onupgradeneeded = () => req.result.createObjectStore(DB_STORE, { keyPath: "id" });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("IndexedDB cannot be opened"));
      req.onblocked = () => reject(new Error("IndexedDB is blocked"));
    }).catch((e) => {
      dbPromise = null;
      throw e;
    });
  return dbPromise;
}

async function tx(mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(DB_STORE, mode);
    const req = fn(t.objectStore(DB_STORE));
    t.oncomplete = () => resolve(req ? req.result : undefined);
    t.onerror = () => reject(t.error || new Error("IndexedDB error"));
    t.onabort = () => reject(t.error || new Error("IndexedDB transaction aborted"));
  });
}

// The added sets in the order they were added; [] when IndexedDB is missing or fails.
export async function loadAddedSets() {
  if (!dbAvailable()) return [];
  try {
    const all = await tx("readonly", (st) => st.getAll());
    return (all || []).sort((a, b) => (a.added || 0) - (b.added || 0));
  } catch {
    return [];
  }
}

export const putAddedSet = (rec) => tx("readwrite", (st) => st.put(rec));
export const deleteAddedSet = (id) => tx("readwrite", (st) => st.delete(id));
