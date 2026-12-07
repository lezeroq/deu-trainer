// The keyboard map (Decision 10 of the phase-5 plan): app.js's keydown listener as data. App turns a keydown into
// a KeyPress, asks keyCommand what it does over the run's view, prevents the browser's own action where app.js
// does, and applies the command. Enter goes on from the feedback sheet, the card and a sitting's shown form; 1/2
// pick an option of the choice (1–3 of a sentence card's choice, 1–9 a form, 1–3 der/die/das); level 2 takes its
// vowels, Backspace and Enter; a sentence card's level 2 takes Enter once every tile is placed; Escape closes the
// card of a tapped word, and nothing else works while it is open.
import type { Peek } from "../../app/peek.ts";
import type { Run, RunView } from "../../app/run.ts";
import * as X from "../../domain/exercises.ts";
import type { Article } from "../../domain/types.ts";

// What the key was pressed on: a button, a field, anything else.
export type KeyTarget = "button" | "input" | "other";

export interface KeyPress {
  key: string;
  meta: boolean;
  ctrl: boolean;
  alt: boolean;
  target: KeyTarget;
}

export type KeyCommand =
  | { kind: "peekClose" }
  | { kind: "sitNext" }
  | { kind: "vowel"; ch: string }
  | { kind: "clearVowel" }
  | { kind: "checkVowels" }
  | { kind: "checkOrder" }
  | { kind: "fchoose"; i: number }
  | { kind: "next" }
  | { kind: "cardNext" }
  | { kind: "choose"; i: number }
  | { kind: "artAnswer"; a: Article };

type Result = { cmd: KeyCommand; prevent: boolean } | null;

const act = (cmd: KeyCommand): Result => ({ cmd, prevent: true });
// a key that taps a button of the screen (app.js's $(…)?.click()): no preventDefault; none there, nothing
const tap = (cmd: KeyCommand | null): Result => (cmd ? { cmd, prevent: false } : null);
// an option's button for the digit `key` of `n` options
const option = (key: string, n: number): number | null => {
  const i = Number(key) - 1;
  return i < n ? i : null;
};

// app.js's branches in its order.
export function keyCommand(k: KeyPress, view: RunView | null, peekOpen: boolean): Result {
  if (k.key === "Escape" && peekOpen) return { cmd: { kind: "peekClose" }, prevent: false };
  if (!view || k.meta || k.ctrl || k.alt || peekOpen) return null;
  const { ex, fb } = view;
  if (k.key === "Enter" && ex && "sit" in ex && ex.sit.shown && !fb && k.target === "other")
    return act({ kind: "sitNext" });
  if (ex?.screen === "2" && !fb && k.target !== "input") {
    // level 2: letter keys fill, Backspace clears the blank before, Enter checks
    const key = k.key.toLowerCase();
    if (ex.vowels.options.includes(key)) return act({ kind: "vowel", ch: key });
    if (k.key === "Backspace") return act({ kind: "clearVowel" });
    if (k.key === "Enter" && k.target !== "button") return act({ kind: "checkVowels" });
    return null;
  }
  // a sentence card's level 2: Enter checks once every tile is placed (from a button: the button's own click)
  if (k.key === "Enter" && ex?.screen === "so" && !fb && k.target === "other" && !ex.order.used.includes(null))
    return act({ kind: "checkOrder" });
  if (/^[1-9]$/.test(k.key) && ex?.screen === "fc" && !fb && k.target !== "input") {
    // the options lock while the right form is shown (aria-disabled: the click does nothing)
    const i = ex.sit.shown ? null : option(k.key, ex.options.length);
    return tap(i === null ? null : { kind: "fchoose", i });
  }
  if (k.key === "Enter" && fb && k.target !== "button") return act({ kind: "next" });
  if (k.key === "Enter" && ex?.screen === "0" && k.target === "other") return act({ kind: "cardNext" });
  if (/^[12]$/.test(k.key) && ex?.screen === "1" && !fb && k.target !== "input") {
    const i = option(k.key, ex.options.length);
    return tap(i === null ? null : { kind: "choose", i });
  }
  // a sentence card's level 1 (DESIGN 15.2): 1–3 its translations
  if (/^[123]$/.test(k.key) && ex?.screen === "sc" && !fb && k.target !== "input") {
    const i = option(k.key, ex.options.length);
    return tap(i === null ? null : { kind: "choose", i });
  }
  if (/^[123]$/.test(k.key) && ex?.screen === "art" && !fb && k.target !== "input") {
    const a = X.ARTICLES[Number(k.key) - 1]!; // der / die / das
    return tap(ex.art?.options.includes(a) ? { kind: "artAnswer", a } : null);
  }
  return null;
}

// The command of a key, as the button or app.js's function it stands for.
export function applyKey(cmd: KeyCommand, run: Run, peek: Peek): void {
  switch (cmd.kind) {
    case "peekClose":
      return peek.close();
    case "sitNext":
      return run.sitNext();
    case "vowel":
      return run.vowel(cmd.ch);
    case "clearVowel":
      return run.clearVowel();
    case "checkVowels":
      return run.checkVowels();
    case "checkOrder":
      return run.checkOrder();
    case "fchoose":
      return run.fchoose(cmd.i);
    case "next":
      return run.next();
    case "cardNext":
      return run.cardNext();
    case "choose":
      return run.choose(cmd.i);
    case "artAnswer":
      return run.artAnswer(cmd.a);
  }
}
