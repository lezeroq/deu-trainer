// The moves of the page that follow a command (Decisions 1 and 9 of the phase-5 plan): the scroll to the top
// after the DOM update, the tab in the address bar, and the word list's place while a word's card is open.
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

// The word list's scroll position while a word's card is open (app.js's ui.words.scroll): the list is drawn anew
// when the card closes, also after a tried exercise or another tab.
let listY = 0;

// A row of the word list (open-word): the list's place is kept, the card shows from its top.
export function openWord(app: App, id: string): void {
  listY = scrollY;
  app.words.open(id);
  toTop();
}

// The card's back button (close-word): the list comes back where it was.
export function closeWord(app: App): void {
  app.words.close();
  void tick().then(() => scrollTo(0, listY));
}
