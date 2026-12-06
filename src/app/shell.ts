// The shell: tabs and routing (app.js's route and A.go), the toast, the first-start window (DESIGN 10.6), the
// start's status, the update banner and the voice with its speak buttons. ui draws the view and keeps the address bar: it calls
// `route(location.hash)` on hashchange, and `route` may be called again for the same tab.
import type { BuiltinEntry } from "./catalog.ts";
import type { Toast } from "./codes.ts";
import type { AppState, Ctx, Tab } from "./context.ts";
import type { Readable } from "./observable.ts";
import type { Clock, Timers, Updates } from "./ports.ts";
import type { TimeTracker } from "./time.ts";
import type { Title } from "../domain/types.ts";

export const TOAST_MS = 2400; // how long a toast shows
export const TOAST_ACTION_MS = 6000; // how long a toast with a button shows
// The browser looks for a new service worker when the page loads; an installed app may stay open for days, so the
// app also asks when it comes back to the foreground, at most once per UPDATE_EVERY of real time.
export const UPDATE_EVERY = 3_600_000;

const TABS: readonly Tab[] = ["learn", "words", "stats", "settings", "sets", "drills"];

export interface ShellView {
  status: AppState["status"];
  tab: Tab;
  focus: boolean; // a run fills the screen: no top bar, no tab bar
  welcome: { sets: { id: string; title: Title; count: number }[] } | null; // the default sets with their size
  toast: Toast | null;
  update: boolean;
  voice: boolean;
  lang: unknown; // the stored settings as they are (Decision 13); ui applies them to the document
  theme: unknown;
}

export interface Shell {
  state: Readable<ShellView>;
  route(hash: string): void; // "#words" or "words"; anything else is learn
  go(tab: Tab): void; // A.go: routes at once; Words on Words closes the word's card
  welcomeOn(): Promise<void>; // welcome-on: the first-start window's button
  welcomeClose(): void; // welcome-close: its close button
  speak(text: string): void; // speak: a word heading's or an example sentence's button
  visibility(visible: boolean): void; // the page is shown or hidden (visibilitychange)
  updateReady(): void; // a new version waits: the banner shows (showUpdate)
  applyUpdate(): void; // the banner's button (update-reload)
}

// app.js's checkForUpdate and its counter (`da1.updateChecks`): the counted check asks the service worker when one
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

// app.js's toast and hideToast over the state: a new toast replaces the one shown, its timer and its button; the
// timer's end hides it and notifies. Hidden, a toast keeps its button (`toastUndo`), as hideToast left the markup.
export function createToaster(c: { state: AppState; timers: Timers; changed(): void }): {
  toast(t: Toast): void;
  hide(): void;
} {
  let cancel: (() => void) | null = null;
  function hide(): void {
    cancel?.();
    cancel = null;
    c.state.toast = null;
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

export function createShell(c: Ctx, time: TimeTracker, updateCheck: UpdateCheck): Shell {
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
    voice: state.voice,
    lang: c.S.settings.lang,
    theme: c.S.settings.theme,
  }));

  function route(hash: string): void {
    const tab = hash.replace("#", "");
    state.tab = TABS.includes(tab as Tab) ? (tab as Tab) : "learn";
    state.confirm = null;
    state.sets.confirm = null;
    if (state.tab !== "sets") state.sets.msg = null;
    state.run = null; // a run ends without saving (close-run saves)
    state.peek = null; // closePeek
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
    // The window shows only outside a run (app.js's render: ui.welcome && !ui.run); its buttons with it (Decision 10).
    async welcomeOn() {
      if (!state.welcome || state.run) return;
      state.welcome = false;
      for (const e of defaults()) await catalog.switchSet(e.id, true);
      hub.changed();
    },
    welcomeClose() {
      if (!state.welcome || state.run) return;
      state.welcome = false;
      c.save("settings");
      hub.changed();
    },
    // app.js's speak action: the voice says it, nothing without one (the port); nothing is drawn again.
    speak(text) {
      c.deps.speech.speak(text);
    },
    // app.js's two visibilitychange listeners in their order: hidden, time tracking saves and starts a new gap;
    // visible, the service worker is asked each time, then the counted check, then the views are drawn again
    // unless a run is open.
    visibility(visible) {
      if (!visible) return time.hidden();
      if (c.deps.updates.registered()) c.deps.updates.update();
      updateCheck.check();
      if (!state.run) hub.changed();
    },
    updateReady() {
      state.update = true;
      hub.changed();
    },
    applyUpdate() {
      if (!state.update) return; // the button is only on the banner (Decision 10)
      c.deps.updates.apply(); // the page reloads: nothing to draw
    },
  };
}
