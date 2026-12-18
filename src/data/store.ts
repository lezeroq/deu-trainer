// Everything the app remembers in its key-value storage (localStorage, through src/platform/storage.ts), under the
// prefix "da1:v2:":
//   settings   { lang, sets, autoplay, theme, groupsOff?, retention?, tr?, forgiveArticle? }
//   learn      { tick, last, progress }: the engine state (engine.ts), keyed by "<set id>:<word id>"
//   days       statistics per day (stats.ts)
//   drills     the records of the drills (drills.ts, DESIGN 12.4): topic id -> item key -> { n, w, d, x }
//   speak      speaking (speak.ts, DESIGN 23.7): { turn, history, days }
//   skills     what the app checked explicitly over the last days (skills.ts, DESIGN 24): topic id -> { days, last }
//   ai         the AI's provider and model (ai.ts, DESIGN 23.6); the key and the usage are not here (data/ai.ts)
// learn, days and drills are stored with short keys (types.ts: StoredLearn, StoredDayStats, StoredDrillRecord) and
// held with the names of types.ts (Learn, DayStats, DrillRecord): stored.ts decodes them after reading and checking,
// and encodes them for writing and the export.
// The backup is exported and imported here; its check is in backup.ts, which also checks each stored setting. The
// added sets are in IndexedDB (addedSets.ts).
import { aiSettingsOf } from "../domain/ai.ts";
import type { AiSettings } from "../domain/ai.ts";
import { skillsOf } from "../domain/skills.ts";
import type { Skills } from "../domain/skills.ts";
import { emptySpeak, speakOf } from "../domain/speak.ts";
import type { Speak } from "../domain/speak.ts";
import type {
  Backup,
  BackupSet,
  Days,
  Drills,
  Learn,
  Settings,
  StoredDayStats,
  StoredDrillRecord,
  StoredLearn,
} from "../domain/types.ts";
import { APP_ID, FORMAT, isCount, isObj, settingProblems } from "./backup.ts";
import type { KeyValue } from "./ports.ts";
import { decodeDays, decodeDrills, decodeLearn, encodeDays, encodeDrills, encodeLearn } from "./stored.ts";

export { APP_ID, FORMAT };
const NS = "da1:v2:";

// sets: set id -> on/off chosen by the user; a set without an entry uses its default (built-in sets: "default"
// of data/sets/index.json; added sets: on). groupsOff (absent until a group is switched off):
// { "<set id>:<group id>": true }, so a group that appears later in a set is on.
// retention (absent until the learner chooses one): the target of the review schedule (DESIGN 14.1), one of
// engine TARGETS; absent means engine TARGET. tr (absent until the learner first opens or closes a gap's
// translation with its bulb): the translation of a sentence with a gap opens by itself (DESIGN 18); absent means false.
// forgiveArticle (absent until the learner first switches it): a right word with a wrong article counts as right
// (DESIGN 20); absent means false.
// Read-only, `sets` too: every store's settings get their own copy of `sets` (settingsOf).
type DefaultSettings = Readonly<Omit<Settings, "sets">> & { readonly sets: Readonly<Record<string, boolean>> };
export const DEFAULT_SETTINGS: DefaultSettings = {
  lang: "ru",
  sets: {},
  autoplay: false,
  theme: "system",
};
const emptyLearn = () => ({ tick: 0, last: null, progress: {} });

// The settings from storage or a backup over the defaults, each one through its check (backup.ts: SETTING_CHECKS):
// a value that fails it is the default, or absent when there is none; anything that is no object is no settings.
// `articles`, the old switch "ask for the article" (DESIGN 20), which stored settings and backups may still have,
// is not read, and the next save leaves it out. `sets` is a copy, never the defaults' object.
function settingsOf(stored: unknown): Settings {
  const s: Record<string, unknown> = Object.assign({}, DEFAULT_SETTINGS, isObj(stored) ? stored : {});
  for (const [k, v] of Object.entries(s))
    if (k === "articles" || settingProblems(k, v).length) {
      if (Object.hasOwn(DEFAULT_SETTINGS, k)) s[k] = DEFAULT_SETTINGS[k as keyof DefaultSettings];
      else delete s[k];
    }
  s.sets = { ...(s.sets as Settings["sets"]) };
  return s as unknown as Settings;
}

// The entries of `v` that are objects; nothing when `v` is no object.
const objectsIn = <T>(v: unknown): Record<string, T> =>
  isObj(v) ? (Object.fromEntries(Object.entries(v).filter(([, x]) => isObj(x))) as Record<string, T>) : {};

// The stored parts as the app holds them, whatever storage gave: a part, or a field of one, that is no object (null,
// a number) is read as empty, as a missing one is. What is stored by the app passes unchanged.
const learnOf = (v: unknown): StoredLearn =>
  isObj(v)
    ? {
        tick: isCount(v.tick) ? v.tick : 0,
        last: typeof v.last === "string" ? v.last : null,
        progress: objectsIn(v.progress),
      }
    : emptyLearn();
const drillsOf = (v: unknown): Record<string, Record<string, StoredDrillRecord>> =>
  Object.fromEntries(Object.entries(objectsIn(v)).map(([topic, recs]) => [topic, objectsIn<StoredDrillRecord>(recs)]));

// The stored parts, as the app holds them.
export interface Stored {
  settings: Settings;
  learn: Learn;
  days: Days;
  drills: Drills;
  speak: Speak;
  skills: Skills;
  ai: AiSettings;
}

const PARTS: readonly (keyof Stored)[] = ["settings", "learn", "days", "drills", "speak", "skills", "ai"];

export interface Store {
  // the parts, read when the store is made; the app changes them in place and saves them
  S: Stored;
  save(...keys: (keyof Stored)[]): boolean; // false: a part could not be written (storage full or blocked)
  // The parts stored anew by another copy of the app (the storage event's key: null for all) are read again into
  // S; returns those read.
  reload(key: string | null): (keyof Stored)[];
  isFirstStart(defaultIds: readonly string[]): boolean;
  exportData(addedSets: readonly BackupSet[], now: Date): Backup;
  applyBackup(obj: Backup): boolean; // false: the progress could not be written
  resetProgress(): boolean;
}

// The store over `kv`: reads the parts now. A part that is
// missing, unreadable, not JSON or not an object gets its default; saving never throws (storage full or blocked).
export function createStore(kv: KeyValue): Store {
  function read(key: string): unknown {
    try {
      const raw = kv.getItem(NS + key);
      return raw == null ? null : (JSON.parse(raw) as unknown);
    } catch {
      return null;
    }
  }

  function write(key: string, value: unknown): boolean {
    try {
      if (value == null) kv.removeItem(NS + key);
      else kv.setItem(NS + key, JSON.stringify(value));
      return true;
    } catch {
      return false; /* storage full or blocked: the app keeps working for this visit */
    }
  }

  const readPart = {
    settings: () => settingsOf(read("settings")),
    learn: () => decodeLearn(learnOf(read("learn"))),
    days: (): Days => decodeDays(objectsIn<StoredDayStats>(read("days"))),
    drills: () => decodeDrills(drillsOf(read("drills"))),
    speak: () => speakOf(read("speak")),
    skills: () => skillsOf(read("skills")),
    ai: () => aiSettingsOf(read("ai")),
  } satisfies { [K in keyof Stored]: () => Stored[K] };

  const S: Stored = {
    settings: readPart.settings(),
    learn: readPart.learn(),
    days: readPart.days(),
    drills: readPart.drills(),
    speak: readPart.speak(),
    skills: readPart.skills(),
    ai: readPart.ai(),
  };

  function reload(key: string | null): (keyof Stored)[] {
    const parts = key === null ? PARTS : PARTS.filter((k) => key === NS + k);
    for (const k of parts) (S as unknown as Record<string, unknown>)[k] = readPart[k]();
    return [...parts];
  }

  // The first start (DESIGN 10.6), by content: no progress at all and no choice stored for any of the default
  // built-in sets (`defaultIds`) in settings.sets. Saving the progress while the window is open (the app going to
  // the background) or other settings (language, theme) does not end it; answering the window stores the choice.
  function isFirstStart(defaultIds: readonly string[]): boolean {
    const sets = S.settings.sets;
    return Object.keys(S.learn.progress).length === 0 && defaultIds.every((id) => !(id in sets));
  }

  // A part as it is stored: learn, days and drills with their short keys.
  const storedPart = (k: keyof Stored): unknown =>
    k === "learn"
      ? encodeLearn(S.learn)
      : k === "days"
        ? encodeDays(S.days)
        : k === "drills"
          ? encodeDrills(S.drills)
          : S[k];

  function save(...keys: (keyof Stored)[]): boolean {
    let ok = true;
    for (const k of keys) ok = write(k, storedPart(k)) && ok;
    return ok;
  }

  /* ---------------- export and import ---------------- */

  // addedSets: the records of the added sets ({ id, file, source, ... }); now: the time of the export.
  function exportData(addedSets: readonly BackupSet[], now: Date): Backup {
    return {
      app: APP_ID,
      format: FORMAT,
      exported: now.toISOString(),
      settings: S.settings,
      learn: encodeLearn(S.learn),
      days: encodeDays(S.days),
      ...(Object.keys(S.drills).length ? { drills: encodeDrills(S.drills) } : {}), // optional (DESIGN 12.4)
      ...(S.speak.turn || S.speak.history.length || Object.keys(S.speak.days).length ? { speak: S.speak } : {}), // optional (DESIGN 23.7)
      ...(Object.keys(S.skills).length ? { skills: S.skills } : {}), // optional (DESIGN 24)
      sets: addedSets.map((r) => ({ id: r.id, file: r.file, source: r.source })),
    };
  }

  // Replaces settings, progress, statistics, the records of the drills, speaking and the skills with a backup that
  // passed checkBackup(), as it is; a backup without drills, speaking or skills clears them. The AI's settings and key stay. The added sets of a backup are stored by the caller (IndexedDB
  // is async).
  function applyBackup(obj: Backup): boolean {
    S.settings = settingsOf(obj.settings);
    S.learn = decodeLearn(obj.learn);
    S.days = decodeDays(obj.days);
    S.drills = decodeDrills(obj.drills || {});
    S.speak = obj.speak || emptySpeak();
    S.skills = skillsOf(obj.skills); // a copy: the backup's object is not held
    return save("settings", "learn", "days", "drills", "speak", "skills");
  }

  function resetProgress(): boolean {
    S.learn = emptyLearn();
    S.days = {};
    S.drills = {};
    S.skills = {};
    return save("learn", "days", "drills", "skills");
  }

  return { S, save, reload, isFirstStart, exportData, applyBackup, resetProgress };
}
