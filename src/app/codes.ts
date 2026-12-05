// Every code the app returns, listed once (Decision 6 of docs/design/plans/2026-12-05-phase-4-app-layer.md): each is
// a key of the interface strings in src/i18n/, which ui turns into text in the learner's language. The app never
// returns text and never reads the interface language; the values a message needs travel with it as data
// (tools/app/codes.test.ts holds every code to the keys).
export const CODES = [
  "error.load",
  // toasts with an undo
  "known.toast",
  "card.reset.toast",
  // a tapped word that is no word of the loaded sets
  "peek.none",
  // Settings: the reset, the import of a backup
  "reset.toast",
  "set.import.ok",
  "set.import.bad",
  "set.import.sets",
  "set.import.noDb",
  "sets.saveFail",
  // the notes under an exercise ("ex.pickArticle" also as a toast)
  "ex.pickArticle",
  "ex.empty",
  "ex.form",
  "ex.synonym",
  "ex.otherWord",
  "ex.otherWordNoHint",
  "ex.forms.wrongForm",
  "ex.forms.fill",
  // the feedback sheet: heads, then notes
  "fb.right",
  "fb.wrong",
  "fb.unknown",
  "sit.right",
  "sit.wrong",
  "fb.completed",
  "fb.entered",
  "fb.formsEntered",
  "fb.dropped",
  "fb.relearn",
  "sit.passed",
  "sit.again",
] as const;

export type Code = (typeof CODES)[number];

// A short message at the bottom of the screen (app.js's toast). One with a button (app.js's `action`) names what
// it undoes in `undo` and stays longer (shell.ts): "I know this" and "Learn again" (marks.ts). `word` is the word
// with its article, `days` the rest the word got (ui counts it with tn("days", …)). "ex.pickArticle": the letters
// were checked before an article was picked. "peek.none": `word` is the token tapped. "set.import.sets": `n` the
// sets the backup brought; "sets.saveFail": `why` the browser's error text (errText).
export type Toast =
  | {
      code: Extract<
        Code,
        "error.load" | "ex.pickArticle" | "reset.toast" | "set.import.ok" | "set.import.bad" | "set.import.noDb"
      >;
      undo?: undefined;
    }
  | { code: Extract<Code, "set.import.sets">; n: number; undo?: undefined }
  | { code: Extract<Code, "sets.saveFail">; why: string; undo?: undefined }
  | { code: Extract<Code, "known.toast">; word: string; days: number; undo: "known" }
  | { code: Extract<Code, "card.reset.toast">; word: string; undo: "reset" }
  | { code: Extract<Code, "peek.none">; word: string; undo?: undefined };

// The note under an exercise (app.js's `ex.note`): what the learner is asked to fix before the answer counts.
export type NoteCode = Extract<
  Code,
  | "ex.pickArticle"
  | "ex.empty"
  | "ex.form"
  | "ex.synonym"
  | "ex.otherWord"
  | "ex.otherWordNoHint"
  | "ex.forms.wrongForm"
  | "ex.forms.fill"
>;

// The head of the feedback sheet: after an answer, and after a sitting.
export type SheetHead = Extract<Code, "fb.right" | "fb.wrong" | "fb.unknown" | "sit.right" | "sit.wrong">;

// A note of the feedback sheet, in the order the sheet shows them; `days` is the rest of a word just learned.
export type SheetNote =
  | { code: Extract<Code, "fb.completed">; days: number }
  | {
      code: Extract<
        Code,
        | "ex.forms.wrongForm"
        | "fb.entered"
        | "fb.formsEntered"
        | "fb.dropped"
        | "fb.relearn"
        | "sit.passed"
        | "sit.again"
      >;
    };

// The browser's error text of a failure (Decision 6, app.js's errText): its message, else the value itself, else "?".
export const errText = (e: unknown): string =>
  // whatever was thrown prints as String prints it, an object without a message as [object Object], as on main
  // eslint-disable-next-line @typescript-eslint/no-base-to-string
  String((e as { message?: unknown } | null | undefined)?.message || e || "?");
