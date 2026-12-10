// Every code the app returns, listed once (Decision 6 of docs/design/plans/2026-12-05-phase-4-app-layer.md): each is
// a key of the interface strings in src/i18n/, which ui turns into text in the learner's language. The app never
// returns text and never reads the interface language; the values a message needs travel with it as data
// (tools/app/codes.test.ts holds every code to the keys).
import type { Problem, SetDiff } from "../domain/sets.ts";
import type { SetFile, SetSource, Title } from "../domain/types.ts";

export const CODES = [
  "error.load",
  // toasts with an undo
  "known.toast",
  "card.reset.toast",
  "snooze.toast",
  // a tapped word that is no word of the loaded sets
  "peek.none",
  // Settings: the reset, the import of a backup
  "reset.toast",
  "set.import.ok",
  "set.import.bad",
  "set.import.sets",
  "set.import.noDb",
  "sets.saveFail",
  // the stored progress (DESIGN 21): a save that failed, a change from another copy of the app; the added sets
  // that could not be read at the start
  "save.fail",
  "sync.elsewhere",
  "sets.readFail",
  // the Sets screen's messages
  "sets.bad",
  "sets.otherId",
  "sets.builtinId",
  "sets.noDb",
  "sets.badLink",
  "sets.fetchFail",
  "sets.added",
  "sets.updated",
  "sets.same",
  "sets.deleted",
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
  "fb.article",
  "fb.completed",
  "fb.entered",
  "fb.formsEntered",
  "fb.dropped",
  "fb.relearn",
  "fb.sentenceCompleted",
  "fb.sentenceEntered",
  "fb.sentenceDropped",
  "fb.sentenceRelearn",
  "sit.passed",
  "sit.again",
  // ?debug: a word put at a level by the card's debug buttons
  "level.badge",
  // the version asked of the server (DESIGN 19): the About button's answers, a full update without the server
  "update.latest",
  "update.offline",
] as const;

export type Code = (typeof CODES)[number];

// A short message at the bottom of the screen (app.js's toast). One with a button (app.js's `action`) names what
// it undoes in `undo` and stays longer (shell.ts): "I know this", "Learn again" and "Put off for an hour"
// (marks.ts). `word` is the word with its article, `days` the rest the word got (ui counts it with tn("days", …)),
// `sentence` a sentence card's text (ui quotes it). "ex.pickArticle": the letters
// were checked before an article was picked. "peek.none": `word` is the token tapped. "level.badge" (?debug): the word
// `id` was put at the level `label` (app.js's toast "<id> → <level.badge>"). "set.import.sets": `n` the
// sets the backup brought; "sets.saveFail": `why` the browser's error text (errText).
export type Toast =
  | {
      code: Extract<
        Code,
        | "error.load"
        | "ex.pickArticle"
        | "reset.toast"
        | "set.import.ok"
        | "set.import.bad"
        | "set.import.noDb"
        | "update.latest"
        | "update.offline"
        | "save.fail"
        | "sync.elsewhere"
        | "sets.readFail"
      >;
      undo?: undefined;
    }
  | { code: Extract<Code, "set.import.sets">; n: number; undo?: undefined }
  | { code: Extract<Code, "sets.saveFail">; why: string; undo?: undefined }
  | { code: Extract<Code, "known.toast">; word: string; days: number; undo: "known"; sentence?: true }
  | { code: Extract<Code, "card.reset.toast">; word: string; undo: "reset"; sentence?: true }
  | { code: Extract<Code, "snooze.toast">; undo: "snooze" }
  | { code: Extract<Code, "peek.none">; word: string; undo?: undefined }
  | { code: Extract<Code, "level.badge">; id: string; label: string; undo?: undefined };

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

// A note of the feedback sheet, in the order the sheet shows them; `days` is the rest of a word just learned (a
// sentence card's notes say "sentence"); "fb.article" a forgiven wrong article (DESIGN 20) with the whole `word`, in
// the warning colour.
export type SheetNote =
  | { code: Extract<Code, "fb.completed" | "fb.sentenceCompleted">; days: number }
  | { code: Extract<Code, "fb.article">; word: string }
  | {
      code: Extract<
        Code,
        | "ex.forms.wrongForm"
        | "fb.entered"
        | "fb.formsEntered"
        | "fb.dropped"
        | "fb.relearn"
        | "fb.sentenceEntered"
        | "fb.sentenceDropped"
        | "fb.sentenceRelearn"
        | "sit.passed"
        | "sit.again"
      >;
    };

// The message of the Sets screen after an add, an update or a delete (app.js's setsMessage). "sets.bad": the file's
// problems (`problems`, shown with the "setErr.<code>" strings) or, for a file that cannot be read, the browser's
// error text (`errors`, errText); "sets.otherId": the file holds set `id`, the set updated is `want`;
// "sets.saveFail" and "sets.fetchFail": `why` the browser's error text or "HTTP <status>" (Decision 6); a set is
// named by its id and title; "sets.added" counts its words and groups; "sets.updated" carries what changed, which ui
// writes with changesText.
export type SetsMessage =
  | { ok: false; code: Extract<Code, "sets.bad">; problems: Problem[]; errors: string[] }
  | { ok: false; code: Extract<Code, "sets.otherId">; id: string; want: string }
  | { ok: false; code: Extract<Code, "sets.builtinId">; id: string }
  | { ok: false; code: Extract<Code, "sets.noDb" | "sets.badLink"> }
  | { ok: false; code: Extract<Code, "sets.saveFail">; why: string }
  | { ok: false; code: Extract<Code, "sets.fetchFail">; url: string; why: string }
  | { ok: true; code: Extract<Code, "sets.added">; set: { id: string; title: Title }; words: number; groups: number }
  | { ok: true; code: Extract<Code, "sets.updated">; set: { id: string; title: Title }; changes: SetDiff }
  | { ok: true; code: Extract<Code, "sets.same">; set: { id: string; title: Title } }
  | { ok: true; code: Extract<Code, "sets.deleted"> };

// The question open on the Sets screen: replace a set that is there with the file just checked (its normalised
// set, the file as parsed and where it came from), or delete an added set.
export type SetsConfirm =
  { kind: "replace"; set: SetFile; file: unknown; source: SetSource } | { kind: "delete"; id: string };

// The browser's error text of a failure (Decision 6, app.js's errText): its message, else the value itself, else "?".
export const errText = (e: unknown): string =>
  // whatever was thrown prints as String prints it, an object without a message as [object Object], as on main
  // eslint-disable-next-line @typescript-eslint/no-base-to-string
  String((e as { message?: unknown } | null | undefined)?.message || e || "?");
