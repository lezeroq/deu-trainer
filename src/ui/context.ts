// What every component reaches without props (Decision 1 of the phase-5 plan): the app and the build's version,
// given by App to its children as Svelte context.
import { getContext, setContext } from "svelte";
import type { App } from "../app/app.ts";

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
