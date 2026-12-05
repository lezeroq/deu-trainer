// What every component reaches without props (Decision 1 of the phase-5 plan): the app and the build's version,
// given by App to its children as Svelte context; and the two moves of the page that follow a command, the scroll
// to the top and the tab in the address bar (Decision 9).
import { getContext, setContext, tick } from "svelte";
import type { App } from "../app/app.ts";
import type { Tab } from "../app/context.ts";

export interface Ui {
  app: App;
  version: string;
}

const KEY = Symbol("ui");

export function provideUi(ui: Ui): void {
  setContext(KEY, ui);
}

export function useUi(): Ui {
  const ui = getContext<Ui | undefined>(KEY);
  if (!ui) throw new Error("useUi() outside App");
  return ui;
}

// After the DOM update, the page at its top (app.js's render(true)).
export function toTop(): void {
  void tick().then(() => scrollTo(0, 0));
}

// A tab's button (app.js's go): the shell routes at once and the address bar follows (its hashchange routes again,
// which changes nothing); the page goes to its top.
export function goTab(app: App, tab: Tab): void {
  app.shell.go(tab);
  if (location.hash !== `#${tab}`) location.hash = tab;
  toTop();
}
