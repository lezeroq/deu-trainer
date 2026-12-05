// The shell: tabs and routing (app.js's route and A.go), the toast, the first-start window (DESIGN 10.6), the
// start's status, the update banner and the voice. ui draws the view and keeps the address bar: it calls
// `route(location.hash)` on hashchange, and `route` may be called again for the same tab.
import type { BuiltinEntry } from "./catalog.ts";
import type { Toast } from "./codes.ts";
import type { AppState, Ctx, Tab } from "./context.ts";
import type { Readable } from "./observable.ts";
import type { Timers } from "./ports.ts";
import type { Title } from "../domain/types.ts";

export const TOAST_MS = 2400; // how long a toast shows
export const TOAST_ACTION_MS = 6000; // how long a toast with a button shows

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
  go(tab: Tab): void; // A.go: routes at once
  welcomeOn(): Promise<void>;
  welcomeClose(): void;
  hideToast(): void;
}

// app.js's toast and hideToast over the state: a new toast replaces the one shown and its timer; the timer's end
// hides it and notifies.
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
    cancel?.();
    cancel = c.timers.after(t.undo ? TOAST_ACTION_MS : TOAST_MS, () => {
      hide();
      c.changed();
    });
  }
  return { toast, hide };
}

export function createShell(c: Ctx): Shell {
  const { state, catalog, hub } = c;
  const defaults = (): BuiltinEntry[] => catalog.sets.filter((e): e is BuiltinEntry => e.builtin && e.default);

  const view = hub.view((): ShellView => ({
    status: state.status,
    tab: state.tab,
    focus: false,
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
    hub.changed();
  }

  return {
    state: view,
    route,
    go: (tab) => route(tab),
    async welcomeOn() {
      state.welcome = false;
      for (const e of defaults()) await catalog.switchSet(e.id, true);
      hub.changed();
    },
    welcomeClose() {
      state.welcome = false;
      c.save("settings");
      hub.changed();
    },
    hideToast() {
      c.hideToast();
      hub.changed();
    },
  };
}
