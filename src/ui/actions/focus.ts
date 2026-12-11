// The focus where app.js moved it (Decision 9 of the phase-5 plan). `focusAnswer` keeps the keyboard up between
// typed questions (app.js's focusAnswer): the answer field, or the first empty gap, gets the focus. Exercise calls it
// where app.js renders the exercise (not after a light bulb), the peek's sheet after it closes. `dropFocus` is the
// one place for app.js's redraw: render() wrote the bars and the view anew, so nothing in them kept the focus.
import type { RunView } from "../../app/run.ts";

// The screens with a typed answer, whose field keeps the keyboard up: a new screen fails the type check until it is
// listed here.
const TYPED: Record<NonNullable<RunView["ex"]>["screen"], boolean> = {
  "0": false,
  "1": false,
  "2": false,
  "3": false,
  "4": false,
  "5": true,
  "5a": true,
  fc: false,
  ft: true,
  fs: true,
  art: false,
  sc: false,
  so: false,
  sg: true,
  sh: true,
  sw: true,
};

export function focusAnswer(view: RunView | null, root: ParentNode): void {
  const ex = view?.ex;
  // a drill's right answer keeps it too: the next exercise follows in a moment
  if (!ex || (view.fb && !view.fb.quiet) || !TYPED[ex.screen]) return;
  const fields = [...root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("#view .gap-in, #answer")];
  (fields.find((f) => !f.value && !f.readOnly) || fields[0])?.focus({ preventScroll: true });
}

// After a command that app.js followed with a redraw (render, renderWordList, renderSets), at each call site where
// a control stays on the screen: the button, switch or field in the bars or the view that has the focus lets go of
// it, as the markup app.js replaced did. A clicked button would otherwise keep it, and Enter or Space would press it
// again where the keyboard map (actions/keys.ts) acts only on a key outside a button. The toast, the update banner,
// the first-start window and the peek's sheet are not part of the redraw.
export function dropFocus(): void {
  const el = document.activeElement;
  if (el instanceof HTMLElement && el.closest("#topbar, #view, #tabbar")) el.blur();
}
