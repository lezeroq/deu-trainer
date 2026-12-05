// The two moves of the page that follow a command (Decisions 1 and 9 of the phase-5 plan): the scroll to the top
// after the DOM update, and the tab in the address bar.
import { tick } from "svelte";
import type { App } from "../../app/app.ts";
import type { Tab } from "../../app/context.ts";

// After the DOM update, the page at its top (app.js's render(true)).
export function toTop(): void {
  void tick().then(() => scrollTo(0, 0));
}

// The address bar shows `tab` (its hashchange routes again, which changes nothing); the page goes to its top.
export function showTab(tab: Tab): void {
  if (location.hash !== `#${tab}`) location.hash = tab;
  toTop();
}

// A tab's button (app.js's go): the shell routes at once and the address bar follows.
export function goTab(app: App, tab: Tab): void {
  app.shell.go(tab);
  showTab(tab);
}
