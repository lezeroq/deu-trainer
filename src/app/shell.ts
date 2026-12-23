// The shell: tabs and routing, the toast, the first-start window (DESIGN 10.6), the start's status, the update banner
// with the version asked of the server (DESIGN 19) and the voice with its speak buttons. ui draws the view and keeps
// the address bar: it calls `route(location.hash)` on hashchange, and `route` may be called again for the same tab.
import type { BuiltinEntry } from "./catalog.ts";
import { dropUndo } from "./marks.ts";
import { closeSpeak } from "./speak.ts";
import type { Toast } from "./codes.ts";
import type { AppState, Ctx, Tab } from "./context.ts";
import type { Readable } from "./observable.ts";
import type { Clock, Timers, Updates } from "./ports.ts";
import type { TimeTracker } from "./time.ts";
import type { Lang, Theme, Title } from "../domain/types.ts";

export const TOAST_MS = 2400; // how long a toast shows
export const TOAST_ACTION_MS = 6000; // how long a toast with a button shows
// The browser looks for a new service worker when the page loads; an installed app may stay open for days, so the
// app also asks when it comes back to the foreground, at most once per UPDATE_EVERY of real time.
export const UPDATE_EVERY = 3_600_000;
// How long taking a new version waits for a service worker that is still installing (DESIGN 21).
export const INSTALL_WAIT_MS = 30_000;

const TABS: readonly Tab[] = ["learn", "words", "stats", "settings", "sets", "drills", "speak", "ailog"];

export interface ShellView {
  status: AppState["status"];
  tab: Tab;
  focus: boolean; // a run fills the screen: no top bar, no tab bar
  welcome: { sets: { id: string; title: Title; count: number }[] } | null; // the default sets with their size
  toast: Toast | null;
  update: boolean; // a new version is there; its banner waits while a run is open (DESIGN 19)
  server: string | null; // the server's version when it is another than the app's own (About: "<own> → <server>")
  checking: boolean; // the About button's check runs: it is disabled
  voice: boolean;
  lang: Lang; // the stored settings (checked when read, data/store.ts); ui applies them to the document
  theme: Theme;
}

export interface Shell {
  state: Readable<ShellView>;
  route(hash: string): void; // "#words" or "words"; anything else is learn
  go(tab: Tab): void; // A.go: routes at once; Words on Words closes the word's card
  welcomeOn(): Promise<void>; // welcome-on: the first-start window's button
  welcomeClose(): void; // welcome-close: its close button
  speak(text: string): void; // speak: a word heading's or an example sentence's button
  visibility(visible: boolean): void; // the page is shown or hidden (visibilitychange)
  storageChanged(key: string | null): void; // another copy of the app stored something (the storage event's key)
  updateReady(): void; // a new version waits: the banner shows (showUpdate)
  applyUpdate(): Promise<void>; // the banner's button (update-reload): takes the new version (DESIGN 19)
  checkUpdate(): Promise<void>; // the About button: asks the server, then takes a newer version or says why not
}

// The update check and its counter (`da1.updateChecks`): the counted check asks the service worker when one
// is registered and an hour of real time has passed since the last one, or since the app was made.
export interface UpdateCheck {
  check(): void;
  checks(back?: number): number; // the checks made; `back` (ms) moves the last one into the past
}

export function createUpdateCheck(c: { updates: Updates; realClock: Clock }): UpdateCheck {
  let lastUpdateCheck = c.realClock.now();
  let updateChecks = 0;
  return {
    check() {
      const now = c.realClock.now();
      if (!c.updates.registered() || now - lastUpdateCheck < UPDATE_EVERY) return;
      lastUpdateCheck = now;
      updateChecks++;
      c.updates.update();
    },
    checks(back = 0) {
      lastUpdateCheck -= back;
      return updateChecks;
    },
  };
}

// The version in the text of js/version.js (`export const VERSION = "<hash>";`, tools/build_app.py), else null.
export function versionOf(text: string): string | null {
  return /\bVERSION\s*=\s*"([\w.-]+)"/.exec(text)?.[1] ?? null;
}

// What the server said: another version than the app's own, the same, or nothing to go by (no answer, an error
// status, a file without a version).
export type ServerVersion = "newer" | "same" | "unknown";

// The version asked of the server (DESIGN 19). `ask` reads the server's js/version.js: another version shows the
// banner and About's "<own> → <server>"; the same takes that back (the banner stays while a service worker waits);
// unknown changes nothing. `take` takes the new version: a waiting service worker takes over, also one that is still
// installing and installs within INSTALL_WAIT_MS; else, when the server answers, the full update (the app's caches
// and its service worker go, the page reloads from the network); without an answer a toast says so and nothing
// changes. It says whether the page is reloading.
export interface VersionCheck {
  ask(): Promise<ServerVersion>;
  take(): Promise<boolean>;
}

export function createVersionCheck(c: Ctx): VersionCheck {
  const { state, hub } = c;
  const { updates, timers } = c.deps;
  // A worker installing now, waited for up to INSTALL_WAIT_MS: whether it is installed in time.
  const installed = (): Promise<boolean> =>
    new Promise((resolve) => {
      const cancel = timers.after(INSTALL_WAIT_MS, () => resolve(false));
      void updates
        .installed()
        .catch(() => false)
        .then((ok) => {
          cancel();
          resolve(ok);
        });
    });
  return {
    async ask() {
      const text = await updates.versionFile().catch(() => null);
      const v = text === null ? null : versionOf(text);
      if (v === null) return "unknown";
      const was = { server: state.server, update: state.update };
      if (v === c.deps.version) {
        if (state.server !== null && !updates.waiting()) state.update = false;
        state.server = null;
      } else {
        state.server = v;
        state.update = true;
      }
      if (state.server !== was.server || state.update !== was.update) hub.changed();
      return v === c.deps.version ? "same" : "newer";
    },
    async take() {
      if (updates.waiting() || (await installed())) {
        updates.apply();
        return true;
      }
      if (await updates.reachable().catch(() => false)) {
        updates.reinstall();
        return true;
      }
      c.toast({ code: "update.offline" });
      return false;
    },
  };
}

// The toast over the state: a new toast replaces the one shown, its timer and its button; the
// timer's end hides it and notifies. Hidden, a toast has no button: its undo is gone with it (DESIGN 21).
export function createToaster(c: { state: AppState; timers: Timers; changed(): void }): {
  toast(t: Toast): void;
  hide(): void;
} {
  let cancel: (() => void) | null = null;
  function hide(): void {
    cancel?.();
    cancel = null;
    c.state.toast = null;
    c.state.toastUndo = null;
  }
  function toast(t: Toast): void {
    c.state.toast = t;
    c.state.toastUndo = t.undo ?? null;
    cancel?.();
    cancel = c.timers.after(t.undo ? TOAST_ACTION_MS : TOAST_MS, () => {
      hide();
      c.changed();
    });
  }
  return { toast, hide };
}

export function createShell(c: Ctx, time: TimeTracker, updateCheck: UpdateCheck, versions: VersionCheck): Shell {
  const { state, catalog, hub } = c;
  const defaults = (): BuiltinEntry[] => catalog.sets.filter((e): e is BuiltinEntry => e.builtin && e.default);

  const view = hub.view((): ShellView => ({
    status: state.status,
    tab: state.tab,
    focus: !!state.run,
    welcome: state.welcome
      ? { sets: defaults().map((e) => ({ id: e.id, title: e.title, count: e.count || 0 })) }
      : null,
    toast: state.toast,
    update: state.update,
    server: state.server,
    checking: state.checking,
    voice: state.voice,
    lang: c.S.settings.lang,
    theme: c.S.settings.theme,
  }));

  // `state.checking` while `job` runs, drawn as it starts and as it ends; it stays set when the job reloads the page.
  async function busy(job: () => Promise<boolean>): Promise<void> {
    state.checking = true;
    hub.changed();
    let leaving = false;
    try {
      leaving = await job();
    } finally {
      if (!leaving) {
        state.checking = false;
        hub.changed();
      }
    }
  }

  function route(hash: string): void {
    const tab = hash.replace("#", "");
    state.tab = TABS.includes(tab as Tab) ? (tab as Tab) : "learn";
    state.confirm = null;
    state.sets.confirm = null;
    if (state.tab !== "sets") state.sets.msg = null;
    state.run = null; // a run ends without saving (close-run saves)
    state.peek = null; // closePeek
    state.aiTest = null;
    state.aiKeys.confirm = false;
    state.aiKeys.msg = null;
    if (state.tab !== "speak") closeSpeak(state); // leaving the speak screen aborts the AI's call (DESIGN 23.5)
    c.wake();
    hub.changed();
  }

  return {
    state: view,
    route,
    // Words tapped on Words closes the open word; from another tab the word's card is still open.
    go(tab) {
      if (tab === "words" && state.tab === "words") state.wordId = null;
      route(tab);
    },
    // The window shows only outside a run; its buttons with it (commands are total).
    async welcomeOn() {
      if (!state.welcome || state.run) return;
      state.welcome = false;
      for (const e of defaults()) await catalog.switchSet(e.id, true);
      c.wake();
      hub.changed();
    },
    // Closed: the default sets stay off, and that choice is stored now.
    welcomeClose() {
      if (!state.welcome || state.run) return;
      state.welcome = false;
      c.S.settings.sets = { ...c.S.settings.sets, ...Object.fromEntries(defaults().map((e) => [e.id, false])) };
      c.save("settings");
      catalog.computeOrder();
      hub.changed();
    },
    // A speak button: the voice says it, nothing without one (the port); nothing is drawn again.
    speak(text) {
      c.deps.speech.speak(text);
    },
    // Hidden, time tracking saves and starts a new gap; visible, the server is asked for its version each time
    // (DESIGN 19), the service worker at most once an hour (the counted check, 10.6), the AI keys are wiped when an
    // hour without use passed while the page slept (no timer runs then), then the views are drawn again unless a run
    // is open.
    visibility(visible) {
      state.hidden = !visible;
      if (!visible) return time.hidden();
      c.deps.keys.check();
      void versions.ask();
      updateCheck.check();
      if (state.run) return;
      c.wake();
      hub.changed();
    },
    // Two open copies of the app (DESIGN 21): the parts another one stored are taken as they are, so this copy
    // never writes its older ones over them. An open run ends and goes home with a toast; an undo of the old state is
    // gone; a choice of sets stored there ends the first-start window here; newly enabled built-in sets load.
    storageChanged(key) {
      const parts = c.deps.store.reload(key);
      if (!parts.length || state.status !== "ready") return;
      dropUndo(c);
      if (state.welcome && !c.deps.store.isFirstStart(defaults().map((e) => e.id))) state.welcome = false;
      catalog.computeOrder();
      if (state.run) {
        state.run = null;
        state.tab = "learn";
        state.peek = null;
        c.toast({ code: "sync.elsewhere" });
      }
      c.wake();
      hub.changed();
      const load = catalog.sets.filter((e): e is BuiltinEntry => e.builtin && !e.set && catalog.setOn(e));
      if (load.length)
        void Promise.all(load.map((e) => catalog.loadBuiltin(e)))
          .catch(() => {})
          .finally(() => {
            catalog.rebuild();
            c.wake();
            hub.changed();
          });
    },
    updateReady() {
      state.update = true;
      hub.changed();
    },
    async applyUpdate() {
      // the button is only on the banner, which waits while a run is open (commands are total)
      if (!state.update || state.checking || state.run) return;
      if (c.deps.updates.waiting()) return c.deps.updates.apply(); // the page reloads: nothing to draw
      await busy(() => versions.take());
    },
    async checkUpdate() {
      if (state.checking) return;
      await busy(async () => {
        const r = await versions.ask();
        if (r === "newer") return versions.take();
        c.toast({ code: r === "same" ? "update.latest" : "update.offline" });
        return false;
      });
    },
  };
}
