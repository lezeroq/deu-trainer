// Keeps the keyboard up between typed questions (Decision 9 of the phase-5 plan, app.js's focusAnswer): the answer
// field, or the first empty gap, gets the focus. Exercise calls it where app.js renders the exercise (not after a
// light bulb), the peek's sheet after it closes.
import type { RunView } from "../../app/run.ts";

const TYPED = ["5", "5a", "ft", "fs"];

export function focusAnswer(view: RunView | null, root: ParentNode): void {
  const ex = view?.ex;
  // a drill's right answer keeps it too: the next exercise follows in a moment
  if (!ex || (view.fb && !view.fb.quiet) || !TYPED.includes(ex.screen)) return;
  const fields = [...root.querySelectorAll<HTMLInputElement>("#view .gap-in, #answer")];
  (fields.find((f) => !f.value && !f.readOnly) || fields[0])?.focus({ preventScroll: true });
}
