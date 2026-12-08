// Everything the app remembers in its key-value storage (localStorage, through src/platform/storage.ts), under the
// prefix "da1:v2:":
//   settings   { lang, sets, autoplay, theme, groupsOff?, retention?, tr?, forgiveArticle? }
//   learn      { tick, last, progress }: the engine state (engine.ts), keyed by "<set id>:<word id>"
//   days       statistics per day (stats.ts)
//   drills     the records of the drills (drills.ts, DESIGN 12.4): topic id -> item key -> { n, w, d, x }
// The backup is exported and imported here; its check is in backup.ts. The added sets are in IndexedDB
// (addedSets.ts).
import type { Backup, BackupSet, Days, Drills, Learn, Settings } from "../domain/types.ts";
import type { KeyValue } from "./ports.ts";

const NS = "da1:v2:";
export const APP_ID = "deu-trainer";
export const FORMAT = 2; // backup format

// sets: set id -> on/off chosen by the user; a set without an entry uses its default (built-in sets: "default"
// of data/sets/index.json; added sets: on). groupsOff (absent until a group is switched off):
// { "<set id>:<group id>": true }, so a group that appears later in a set is on.
// retention (absent until the learner chooses one): the target of the review schedule (DESIGN 14.1), one of
// engine TARGETS; absent means engine TARGET. tr (absent until the learner first opens or closes a gap's
// translation with its bulb): the translation of a sentence with a gap opens by itself (DESIGN 18); absent means false.
// forgiveArticle (absent until the learner first switches it): a right word with a wrong article counts as right
// (DESIGN 20); absent means false.
// Read-only, `sets` too: a store whose stored settings have no `sets` shares the defaults' object (createStore's
// Object.assign).
type DefaultSettings = Readonly<Omit<Settings, "sets">> & { readonly sets: Readonly<Record<string, boolean>> };
export const DEFAULT_SETTINGS: DefaultSettings = {
  lang: "ru",
  sets: {},
  autoplay: false,
  theme: "system",
};
const emptyLearn = (): Learn => ({ tick: 0, last: null, progress: {} });

// The settings from storage or a backup over the defaults, without `articles`: the old switch "ask for the article"
// (DESIGN 20), which stored settings and backups may still have; it is not read, and the next save leaves it out.
function withDefaults(stored: unknown): Settings {
  const s = Object.assign({}, DEFAULT_SETTINGS, stored) as Settings & { articles?: unknown };
  delete s.articles;
  return s;
}

// The four stored parts, as the app holds them.
export interface Stored {
  settings: Settings;
  learn: Learn;
  days: Days;
  drills: Drills;
}

export interface Store {
  // the parts, read when the store is made; the app changes them in place and saves them
  S: Stored;
  save(...keys: (keyof Stored)[]): void;
  isFirstStart(defaultIds: readonly string[]): boolean;
  exportData(addedSets: readonly BackupSet[], now: Date): Backup;
  applyBackup(obj: Backup): void;
  resetProgress(): void;
}

// The store over `kv`: reads the four parts now (as the old app's start did). A part that is
// missing, unreadable or not JSON gets its default; saving never throws (storage full or blocked).
export function createStore(kv: KeyValue): Store {
  function read(key: string, fallback: unknown): unknown {
    try {
      const raw = kv.getItem(NS + key);
      return raw == null ? fallback : (JSON.parse(raw) as unknown);
    } catch {
      return fallback;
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

  const S: Stored = {
    settings: withDefaults(read("settings", {})),
    learn: Object.assign(emptyLearn(), read("learn", {})),
    days: read("days", {}) as Days,
    drills: (read("drills", null) || {}) as Drills,
  };

  // The first start (DESIGN 10.6), by content: no progress at all and no choice stored for any of the default
  // built-in sets (`defaultIds`) in settings.sets. Saving the progress while the window is open (the app going to
  // the background) or other settings (language, theme) does not end it; answering the window stores the choice.
  function isFirstStart(defaultIds: readonly string[]): boolean {
    const sets = S.settings.sets || {};
    return Object.keys(S.learn.progress || {}).length === 0 && defaultIds.every((id) => !(id in sets));
  }

  function save(...keys: (keyof Stored)[]): void {
    for (const k of keys) write(k, S[k]);
  }

  /* ---------------- export and import ---------------- */

  // addedSets: the records of the added sets ({ id, file, source, ... }); now: the time of the export.
  function exportData(addedSets: readonly BackupSet[], now: Date): Backup {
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

  // Replaces settings, progress, statistics and the records of the drills with a backup that passed checkBackup(),
  // as it is; a backup without drills clears them. The added sets of a backup are stored by the caller (IndexedDB
  // is async).
  function applyBackup(obj: Backup): void {
    S.settings = withDefaults(obj.settings);
    S.learn = obj.learn;
    S.days = obj.days;
    S.drills = obj.drills || {};
    save("settings", "learn", "days", "drills");
  }

  function resetProgress(): void {
    S.learn = emptyLearn();
    S.days = {};
    S.drills = {};
    save("learn", "days", "drills");
  }

  return { S, save, isFirstStart, exportData, applyBackup, resetProgress };
}
