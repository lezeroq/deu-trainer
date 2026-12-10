// The Settings screen (app.js's viewSettings and the set-*, ask-reset, confirm-cancel, reset-do and export actions)
// and the import of a backup (importBackup). The stored settings are shown as they are: the store checked each one
// when it read them (data/store.ts), so they are what their type says. The export and the stamps of the sets a backup brings use real time;
// the export's name uses the day of the ?debug-shiftable clock (Decision 5).
import { readBackup } from "../data/backup.ts";
import * as E from "../domain/engine.ts";
import * as SE from "../domain/sets.ts";
import type { AddedSet, Lang, Theme, Title } from "../domain/types.ts";
import type { BuiltinEntry } from "./catalog.ts";
import { errText } from "./codes.ts";
import type { Toast } from "./codes.ts";
import type { Ctx } from "./context.ts";
import * as M from "./marks.ts";
import type { Readable } from "./observable.ts";
import type { PickedFile } from "./ports.ts";

// `setsOn` every set that is on, loaded or not; `forgiveArticle` the switch of DESIGN 20 (absent: off); `autoplay`
// the switch as shown: on only with a German voice (`voice`, without which it is disabled); `retention` the target
// chosen, else engine TARGET; `targets` the ones offered; `confirmReset` the question before a reset is open; `debug`
// the day shift and today (?debug only): the section's buttons are app.debug's shiftDays(1), restAll() and
// fakeHistory() (app.js's debug-day, debug-rest and debug-history call da1's).
export interface SettingsView {
  setsOn: { id: string; title: Title }[];
  forgiveArticle: boolean;
  autoplay: boolean;
  voice: boolean;
  retention: number;
  targets: readonly number[];
  lang: Lang;
  theme: Theme;
  confirmReset: boolean;
  debug: { shift: number; today: string } | null;
}

// `exportFile` gives the backup's file name and text; ui shares or downloads it. `importFile` takes the file chosen
// (a file that cannot be read is no backup), `importBackup` its text.
export interface SettingsScreen {
  state: Readable<SettingsView>;
  setLang(l: Lang): void;
  setTheme(t: Theme): void;
  setRetention(v: number): void;
  setForgiveArticle(on: boolean): void;
  setAutoplay(on: boolean): void;
  askReset(): void;
  cancelReset(): void;
  reset(): void;
  exportFile(): { name: string; json: string };
  importFile(file: PickedFile): Promise<void>;
  importBackup(text: string): Promise<void>;
}

export function createSettings(c: Ctx): SettingsScreen {
  const { S, state, catalog, hub, deps } = c;
  // The screen's buttons and switches are there (Decision 10).
  const shown = (): boolean => !state.run && state.tab === "settings";

  const view = hub.view((): SettingsView => {
    const s = { retention: E.TARGET, ...S.settings };
    return {
      setsOn: catalog.sets.filter((e) => catalog.setOn(e)).map((e) => ({ id: e.id, title: e.title })),
      forgiveArticle: !!s.forgiveArticle,
      autoplay: !!s.autoplay && state.voice,
      voice: state.voice,
      retention: s.retention,
      targets: E.TARGETS,
      lang: s.lang,
      theme: s.theme,
      confirmReset: state.confirm === "reset",
      debug: deps.debug ? { shift: deps.debug.shiftDays(), today: c.today() } : null,
    };
  });

  // Stores the settings at once and draws again (app.js's set-* actions and the switches' change handler).
  function store(change: () => void): void {
    if (!shown()) return;
    change();
    c.save("settings");
    hub.changed();
  }

  const refuse = (): void => {
    c.toast({ code: "set.import.bad" });
    hub.changed();
  };

  // Backup import (format 2, with the added sets), in app.js's order: the check, the sets stored one by one, then
  // the progress. Nothing changes unless the whole file passes the check; a set that cannot be stored stops the
  // import before the progress is applied (the sets stored before it stay, with their words). A progress that
  // cannot be written says so instead of "loaded" (DESIGN 21). Only from Settings (its button); a run the learner
  // opened while the sets were being stored ends before the progress is taken, and the undo on offer goes.
  async function importBackup(text: string): Promise<void> {
    if (!shown()) return;
    let obj: unknown;
    try {
      obj = JSON.parse(text);
    } catch (err) {
      console.warn("import rejected:", String(err));
      return refuse();
    }
    const read = readBackup(
      obj,
      catalog.sets.filter((e) => e.builtin).map((e) => e.id),
    );
    if ("problems" in read) {
      console.warn("import rejected:", read.problems);
      return refuse();
    }
    const { backup } = read;
    let note: Toast = { code: "set.import.ok" };
    const sets = backup.sets;
    if (sets.length && !deps.addedSets.dbAvailable()) note = { code: "set.import.noDb" };
    else if (sets.length) {
      try {
        for (const r of sets) {
          // a backup brings no built-in set (checkBackup), so a set of the same id is an added one
          const old = catalog.addedById(r.id);
          const rec: AddedSet = {
            ...r,
            added: old?.rec.added ?? deps.realClock.now(),
            updated: deps.realClock.now(),
          };
          await deps.addedSets.putAddedSet(rec);
          catalog.putAdded(rec, SE.checkSet(r.file).set!); // it passed the check with the backup
        }
      } catch (e) {
        c.toast({ code: "sets.saveFail", why: errText(e) });
        return hub.changed();
      }
      note = { code: "set.import.sets", n: sets.length };
    }
    state.run = null;
    M.dropUndo(c);
    if (!deps.store.applyBackup(backup)) note = { code: "save.fail" };
    state.welcome = false;
    try {
      await Promise.all(
        catalog.sets
          .filter((e): e is BuiltinEntry => e.builtin && catalog.setOn(e) && !e.set)
          .map((e) => catalog.loadBuiltin(e)),
      );
    } catch {
      /* the set loads with the others after the first screen */
    }
    catalog.rebuild();
    c.toast(note);
    c.wake(); // home or the statistics, when the learner went there meanwhile
    hub.changed();
  }

  return {
    state: view,
    setLang: (l) => store(() => (S.settings.lang = l)),
    setTheme: (t) => store(() => (S.settings.theme = t)),
    setRetention(v) {
      if (!E.TARGETS.includes(v)) return; // the buttons offer the targets only (Decision 10)
      store(() => (S.settings.retention = v));
    },
    setForgiveArticle: (on) => store(() => (S.settings.forgiveArticle = on)),
    setAutoplay(on) {
      if (!state.voice) return; // the switch is disabled without a German voice (Decision 10)
      store(() => (S.settings.autoplay = on));
    },
    askReset() {
      if (!shown()) return;
      state.confirm = state.confirm === "reset" ? null : "reset";
      hub.changed();
    },
    cancelReset() {
      if (state.confirm !== "reset") return; // the button is in the question
      state.confirm = null;
      hub.changed();
    },
    reset() {
      if (state.confirm !== "reset") return; // "yes" is in the question
      M.dropUndo(c);
      const ok = deps.store.resetProgress();
      state.confirm = null;
      c.toast({ code: ok ? "reset.toast" : "save.fail" });
      hub.changed();
    },
    exportFile: () => ({
      name: `deu-trainer-${c.today()}.json`,
      json: JSON.stringify(deps.store.exportData(catalog.addedRecords(), new Date(deps.realClock.now()))),
    }),
    // A file that breaks off while it is read is no backup (DESIGN 21).
    async importFile(file) {
      if (!shown()) return;
      let text: string;
      try {
        text = await file.text();
      } catch (err) {
        console.warn("import rejected:", String(err));
        return refuse();
      }
      await importBackup(text);
    },
    importBackup,
  };
}
