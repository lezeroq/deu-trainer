// The typed answers' fields and the run (the protocol of Run.submit*): a field is never drawn from the view while
// its question is open, so a redraw keeps the text and the caret. What the run returns says what the field keeps.
import type { RunView } from "../../app/run.ts";
import { dropFocus } from "./focus.ts";

type Field = HTMLInputElement | HTMLTextAreaElement;

// A typed answer handed to the run (AnswerField, SentenceTyping): `keep` is the text the field keeps while the
// question stays open (what was typed after a note, "" for a retry), with the keyboard up; null: it was answered,
// and the view draws the field (showAnswered).
export function keepTyped(field: Field | undefined, keep: string | null): void {
  if (!field || keep === null) return;
  field.value = keep;
  field.focus();
}

// Once answered, the field shows `text` (null: still asked), written once. With the sheet (`sheet`) it lets go of
// the focus: the keyboard goes down, and Enter goes on from the sheet, as the keyboard map acts only on a key outside
// a button.
export function showAnswered(field: Field | undefined, text: string | null, sheet: boolean): void {
  if (!field || text === null) return;
  field.value = text;
  if (sheet) dropFocus();
}

// The gaps of a form handed to the run (FormsGap's gaps, SentenceBlanks' blanks): what each `.gap-in` field holds
// and the one with the focus. The fields' text is the caller's (`set`); the run says where the focus goes and
// whether the text stays (not after a retry). With the sheet the gaps let go of the focus; a drill's right answer
// (quiet) keeps it, as the next exercise follows in a moment.
export function submitGaps(
  form: HTMLFormElement | undefined,
  submit: (values: readonly string[], from: number) => { keep: boolean; focus: number } | null,
  view: () => RunView,
  set: (values: string[]) => void,
): void {
  const fields = form ? [...form.querySelectorAll<HTMLInputElement>(".gap-in")] : [];
  const typed = fields.map((f) => f.value);
  set(typed);
  const out = submit(typed, fields.indexOf(document.activeElement as HTMLInputElement));
  if (!out) return;
  if (!out.keep) set(typed.map(() => ""));
  const fb = view().fb;
  if (!fb) fields[out.focus]?.focus();
  else if (!fb.quiet) dropFocus();
}
