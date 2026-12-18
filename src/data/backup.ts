// The strict check of a backup (format 2) before it is imported (store.ts: applyBackup). The problems are English
// diagnostics for the console, not interface text: the learner sees only that the file is not a backup.
import { BIT_GAP, BIT_RECALL, FORMS_REVIEW, MAX_IV, SNOOZE_WINDOW, TARGETS } from "../domain/engine.ts";
import { checkSet, ID_RE, isUid } from "../domain/sets.ts";
import { isDayKey, skillDayOk, skillLastOk } from "../domain/skills.ts";
import { dayOk, entryOk, HISTORY_MAX } from "../domain/speak.ts";
import { LANG_IDS } from "../domain/types.ts";
import type { Backup, Lang, Settings, SetSource } from "../domain/types.ts";

export const APP_ID = "deu-trainer";
export const FORMAT = 2; // backup format

// What the check reads a JSON object as.
type Obj = Record<string, unknown>;

const TOP_KEYS = ["app", "format", "exported", "settings", "learn", "days", "drills", "speak", "skills", "sets"];
const WORD_KEYS = ["s", "f", "at", "p", "iv", "due", "clean", "n", "w", "t"];
const DAY_KEYS = ["ms", "ex", "ok", "new", "learned", "reviewed"];
const DRILL_KEYS = ["n", "w", "d", "x"];
const TOPIC_RE = /^[a-z0-9-]+$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const THEMES = ["system", "light", "dark"];

export const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
export const isCount = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
const isTime = (v: unknown): v is number => Number.isFinite(v) && (v as number) >= 0;
const isDay = (v: unknown): v is string => typeof v === "string" && DAY.test(v);
const between = (v: unknown, lo: number, hi: number): v is number =>
  Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
const sameKeys = (obj: Obj, keys: readonly string[]) =>
  Object.keys(obj).length === keys.length && keys.every((k) => k in obj);
const unknownKeys = (obj: Obj, allowed: readonly string[]) => Object.keys(obj).filter((k) => !allowed.includes(k));
const setKnown = (id: unknown) => typeof id === "string" && ID_RE.test(id);

// The check of one setting's value: its problems, none when it is valid.
type SettingCheck = (v: unknown) => string[];
const flag =
  (k: string): SettingCheck =>
  (v) =>
    typeof v === "boolean" ? [] : [`${k} is not true/false`];
// Every setting a backup or the stored settings may hold, with its check: a key of Settings that is missing here,
// or one that is not a key of Settings, is a type error. "articles": the old switch "ask for the article" (DESIGN
// 20), still accepted (true or false) so that older backups import; the store drops it.
export const SETTING_CHECKS: Readonly<Record<keyof Settings | "articles", SettingCheck>> = {
  lang: (v) => (LANG_IDS.includes(v as Lang) ? [] : [`unknown language ${String(v)}`]),
  sets: (v) =>
    !isObj(v)
      ? ["sets is not an object"]
      : Object.entries(v).flatMap(([id, on]) =>
          !setKnown(id) ? [`unknown set ${id}`] : typeof on !== "boolean" ? [`set ${id} is not true/false`] : [],
        ),
  autoplay: flag("autoplay"),
  theme: (v) => (THEMES.includes(v as string) ? [] : [`unknown theme ${String(v)}`]),
  groupsOff: (v) =>
    !isObj(v)
      ? ["groupsOff is not an object"]
      : Object.entries(v).flatMap(([key, off]) => {
          const [set, group, more] = key.split(":");
          if (more !== undefined || !setKnown(set) || !ID_RE.test(group ?? "")) return [`groupsOff: bad group ${key}`];
          return off === true ? [] : [`groupsOff ${key} is not true`];
        }),
  retention: (v) => (TARGETS.includes(v as number) ? [] : [`unknown retention ${String(v)}`]),
  tr: flag("tr"),
  forgiveArticle: flag("forgiveArticle"),
  articles: flag("articles"),
};
// The problems of a setting `k` with the value `v`; a key that is no setting is one.
export const settingProblems = (k: string, v: unknown): string[] =>
  Object.hasOwn(SETTING_CHECKS, k) ? SETTING_CHECKS[k as keyof typeof SETTING_CHECKS](v) : [`unknown setting ${k}`];

// A word's state as stored, with its short keys (the names in code: src/data/stored.ts). The ranges cover both
// paths of DESIGN 11.2: a word without forms has steps 0..5, a forms word steps 0..7. p holds the review bits
// (BIT_GAP, BIT_RECALL: 0..3). Which path a word follows is in its set, which may not be present, so the check
// takes the wider range.
// The memory state of DESIGN 14.2 (st, df, lr) comes as a whole: all three or none, and a learned word (iv >= 1)
// has it. iv is 0..MAX_IV. `sn`, a card put off until a time, and `wr`, its last answers (DESIGN 17), may be there.
const MAX_P = BIT_GAP | BIT_RECALL;
const MEMORY_KEYS = ["st", "df", "lr"];
// A card put off (DESIGN 17): until a time, optional.
const SNOOZE_KEY = "sn";
// The card's last SNOOZE_WINDOW judged answers as bits (DESIGN 17): an integer 0..MAX_WR, optional.
const WRONG_KEY = "wr";
const MAX_WR = (1 << SNOOZE_WINDOW) - 1;
const memoryOk = (e: Obj) =>
  Number.isFinite(e.st) &&
  (e.st as number) > 0 &&
  Number.isFinite(e.df) &&
  (e.df as number) >= 1 &&
  (e.df as number) <= 10 &&
  isDay(e.lr);
// The problem of a word's state, or null when it is valid.
function wordProblem(e: unknown): string | null {
  if (
    !isObj(e) ||
    !WORD_KEYS.every((k) => k in e) ||
    unknownKeys(e, [...WORD_KEYS, ...MEMORY_KEYS, SNOOZE_KEY, WRONG_KEY]).length
  )
    return "is malformed";
  if (SNOOZE_KEY in e && !isTime(e.sn)) return `has sn ${JSON.stringify(e.sn)}, not a time`;
  if (WRONG_KEY in e && !between(e.wr, 0, MAX_WR)) return `has wr ${JSON.stringify(e.wr)}, not 0..${MAX_WR}`;
  if (!between(e.s, 0, FORMS_REVIEW)) return `has step ${JSON.stringify(e.s)}, not 0..${FORMS_REVIEW}`;
  if (!between(e.p, 0, MAX_P)) return `has p ${JSON.stringify(e.p)}, not 0..${MAX_P}`;
  const missing = MEMORY_KEYS.filter((k) => !(k in e));
  if (missing.length === 0 && !memoryOk(e)) return "has a bad memory state (st, df, lr)";
  if (missing.length && missing.length < MEMORY_KEYS.length)
    return `has no ${missing.join(" and ")}: st, df and lr come together`;
  if (missing.length && (e.iv as number) >= 1) return "is learned but has no memory state (st, df, lr)";
  const ok =
    isCount(e.f) &&
    Number.isInteger(e.at) &&
    between(e.iv, 0, MAX_IV) &&
    (e.due === null || isDay(e.due)) &&
    typeof e.clean === "boolean" &&
    isCount(e.n) &&
    isCount(e.w) &&
    e.w <= e.n &&
    isTime(e.t);
  return ok ? null : "is malformed";
}

// A record of a drill (DESIGN 12.4): written on an answer, so at least one; x = 1 only after a wrong answer.
function drillRecordOk(r: unknown): boolean {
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
// The key of an item: a progress key, for some topics plus "|" and a part of the word (forms: the slot). A word id
// may hold "|", so the part is what follows the last one.
const drillKeyOk = (key: string) => {
  const i = key.lastIndexOf("|");
  return isUid(key) || (i > 0 && isUid(key.slice(0, i)) && TOPIC_RE.test(key.slice(i + 1)));
};

// Where an added set came from (SetSource): a file by name, or an http(s) link.
export function sourceOk(s: unknown): s is SetSource {
  if (!isObj(s)) return false;
  if (s.kind === "file") return sameKeys(s, ["kind", "name"]) && typeof s.name === "string";
  if (s.kind === "url") return sameKeys(s, ["kind", "url"]) && typeof s.url === "string" && /^https?:\/\//.test(s.url);
  return false;
}

// Checks a backup (format 2). builtinSets: the ids of the built-in sets, which a backup cannot bring. A progress
// key only has to look like "<set id>:<word id>" and a set switch like a set id, because the set may not be
// present. Returns the problems; an empty list means the file is valid.
export function checkBackup(obj: unknown, builtinSets: readonly string[]): string[] {
  const problems: string[] = [];
  const bad = (msg: string) => problems.push(msg);
  if (!isObj(obj)) return ["not a JSON object"];
  if (obj.app !== APP_ID) bad(`app ${JSON.stringify(obj.app)} is not ${APP_ID}`);
  if (obj.format !== FORMAT) {
    bad(`unknown format ${String(obj.format)}`);
    return problems;
  }
  if (typeof obj.exported !== "string") bad("exported is not a date string");
  for (const k of unknownKeys(obj, TOP_KEYS)) bad(`unknown key ${k}`);

  const s = obj.settings;
  if (!isObj(s)) bad("settings is not an object");
  else for (const [k, v] of Object.entries(s)) problems.push(...settingProblems(k, v));

  const L = obj.learn;
  if (!isObj(L) || !sameKeys(L, ["tick", "last", "progress"])) bad("learn is malformed");
  else {
    if (!isCount(L.tick)) bad("tick is not a count");
    // an object prints as [object Object], as it always did: the problems stay word for word
    // eslint-disable-next-line @typescript-eslint/no-base-to-string
    if (L.last !== null && !isUid(L.last)) bad(`last: unknown word ${String(L.last)}`);
    if (!isObj(L.progress)) bad("progress is not an object");
    else
      for (const [id, e] of Object.entries(L.progress)) {
        if (!isUid(id)) bad(`progress: unknown word ${id}`);
        else {
          const problem = wordProblem(e);
          if (problem) bad(`progress ${id} ${problem}`);
        }
      }
  }

  if (!isObj(obj.days)) bad("days is not an object");
  else
    for (const [day, d] of Object.entries(obj.days)) {
      if (!DAY.test(day)) bad(`days: ${day} is not a day`);
      else if (
        !isObj(d) ||
        !sameKeys(d, DAY_KEYS) ||
        !DAY_KEYS.every((k) => isCount(d[k])) ||
        (d.ok as number) > (d.ex as number)
      )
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

  // optional (DESIGN 23.7): the turn, the history (each entry and its checked result), the day counts
  if ("speak" in obj) {
    const sp = obj.speak;
    if (!isObj(sp) || !sameKeys(sp, ["turn", "history", "days"])) bad("speak is malformed");
    else {
      if (!isCount(sp.turn)) bad("speak: turn is not a count");
      if (!Array.isArray(sp.history) || sp.history.length > HISTORY_MAX) bad("speak: history is not a list");
      else (sp.history as unknown[]).forEach((e, i) => entryOk(e) || bad(`speak: history ${i + 1} is malformed`));
      if (!isObj(sp.days)) bad("speak: days is not an object");
      else
        for (const [day, d] of Object.entries(sp.days))
          if (!DAY.test(day) || !dayOk(d)) bad(`speak: day ${day} is malformed`);
    }
  }

  // optional (DESIGN 24): per topic the days' counts and the items' latest answers; any topic id, as for drills
  if ("skills" in obj) {
    if (!isObj(obj.skills)) bad("skills is not an object");
    else
      for (const [topic, r] of Object.entries(obj.skills)) {
        if (!TOPIC_RE.test(topic)) bad(`skills: bad topic ${topic}`);
        else if (!isObj(r) || !sameKeys(r, ["days", "last"]) || !isObj(r.days) || !isObj(r.last))
          bad(`skills ${topic} is malformed`);
        else {
          for (const [day, d] of Object.entries(r.days))
            if (!isDayKey(day) || !skillDayOk(d)) bad(`skills ${topic}: day ${day} is malformed`);
          for (const [key, l] of Object.entries(r.last)) {
            if (!drillKeyOk(key)) bad(`skills ${topic}: bad item ${key}`);
            else if (!skillLastOk(l)) bad(`skills ${topic} ${key} is malformed`);
          }
        }
      }
  }

  if (!Array.isArray(obj.sets)) bad("sets is not a list");
  else {
    const ids = new Set<unknown>();
    (obj.sets as unknown[]).forEach((r, i) => {
      if (!isObj(r) || !sameKeys(r, ["id", "file", "source"])) return bad(`sets ${i + 1} is malformed`);
      if (builtinSets.includes(r.id as string)) return bad(`sets ${i + 1}: ${String(r.id)} is a built-in set`);
      if (ids.has(r.id)) return bad(`sets ${i + 1}: ${String(r.id)} twice`);
      ids.add(r.id);
      if (!sourceOk(r.source)) bad(`sets ${i + 1}: bad source`);
      const res = checkSet(r.file);
      if (!res.set) bad(`sets ${i + 1}: the set file does not pass the check (${res.problems[0]!.code})`);
      else if (res.set.id !== r.id) bad(`sets ${i + 1}: id ${String(r.id)} is not the file's id`);
    });
  }
  return problems;
}

// The typed path to an import: the backup itself when the whole of it passes checkBackup, else the problems. The
// one cast from the parsed JSON to a Backup is here, and the check backs the whole type.
export function readBackup(obj: unknown, builtinSets: readonly string[]): { backup: Backup } | { problems: string[] } {
  const problems = checkBackup(obj, builtinSets);
  return problems.length ? { problems } : { backup: obj as Backup };
}
