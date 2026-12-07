// "I know this" and "Learn again", each with an undo in its toast (app.js's markWordLearned, relearnWord and the
// undo-known and undo-reset actions), and "Put off for an hour" (DESIGN 17) with its undo. The undo is offered until
// the next answer (run.ts clears it). None of these notifies: the command that calls them ends with changed().
import * as E from "../domain/engine.ts";
import * as X from "../domain/exercises.ts";
import * as F from "../domain/forms.ts";
import * as ST from "../domain/stats.ts";
import type { Word, WordState } from "../domain/types.ts";
import type { Ctx } from "./context.ts";

// The last "I know this" (the word's state before, whether it counted as learned today, the word introduced in its
// place), "Learn again" (what restoreWord needs) or "Put off for an hour" (the word's state before, its wrong answers
// in a row, the new words the run introduced right after it: run.ts fills them in).
export type Undo =
  | { kind: "known"; id: string; day: string; prev: WordState | null; counted: boolean; added: string | null }
  | { kind: "reset"; id: string; saved: { prev: WordState | null; last: boolean } }
  | { kind: "snooze"; id: string; prev: WordState; wrong: number; added: string[] };

// A toast naming a sentence card says so: ui quotes the sentence (DESIGN 15.5).
const sentence = (w: Word): { sentence?: true } => (X.isSentence(w) ? { sentence: true } : {});

// "I know this" (exercise screens and the word card): learned at once, with an undo in the toast. The word's wrong
// answers in a row (DESIGN 17) start again.
export function markLearned(c: Ctx, id: string): void {
  c.state.wrongRow.delete(id);
  const day = c.today();
  const res = E.markLearned(c.S.learn, id, day, c.catalog.trackOf(id), c.engineCtx());
  if (res.counted) ST.countMarked(c.S.days, day, 1);
  c.save("learn", "days");
  c.state.undo = { kind: "known", id, day, prev: res.prev, counted: res.counted, added: res.added };
  const days = c.S.learn.progress[id]!.iv;
  const w = c.catalog.mustWord(id);
  c.toast({ code: "known.toast", word: F.headOf(w), days, undo: "known", ...sentence(w) });
}

// "Learn again" (the word card and a swipe in the word list): the word is new, with an undo in the toast. Its wrong
// answers in a row (DESIGN 17) start again.
export function relearn(c: Ctx, id: string): void {
  c.state.wrongRow.delete(id);
  c.state.undo = { kind: "reset", id, saved: E.resetWord(c.S.learn, id) };
  c.save("learn");
  const w = c.catalog.mustWord(id);
  c.toast({ code: "card.reset.toast", word: F.headOf(w), undo: "reset", ...sentence(w) });
}

// The undo of "I know this": the word as it was and the day's count; the word that took its place goes again,
// unless it is the exercise on the screen.
export function undoKnown(c: Ctx): void {
  const u = c.state.undo;
  if (u?.kind !== "known") return;
  E.undoWord(c.S.learn, u.id, u.prev, u.added ? [u.added] : [], c.state.run?.ex?.id ?? null);
  if (u.counted) ST.countMarked(c.S.days, u.day, -1);
  c.save("learn", "days");
  c.state.undo = null;
  c.hideToast();
}

// "Put off for an hour" (DESIGN 17): the word is out of the queue for an hour, its wrong answers in a row start
// again at 0, with an undo in the toast. No answer is counted. The new words the run then introduces are added to the
// undo by run.ts.
export function snooze(c: Ctx, id: string): void {
  const prev = E.snooze(c.S.learn, id, c.deps.clock.now());
  if (!prev) return;
  c.save("learn");
  c.state.undo = { kind: "snooze", id, prev, wrong: c.state.wrongRow.get(id) ?? 0, added: [] };
  c.state.wrongRow.delete(id);
  c.toast({ code: "snooze.toast", undo: "snooze" });
}

// The undo of "Put off for an hour": the word's state and its wrong answers in a row as they were; the new words its
// place let in go again unless answered or on the screen (DESIGN 17, as the undo of "I know this").
export function undoSnooze(c: Ctx): void {
  const u = c.state.undo;
  if (u?.kind !== "snooze") return;
  E.undoWord(c.S.learn, u.id, u.prev, u.added, c.state.run?.ex?.id ?? null);
  if (u.wrong) c.state.wrongRow.set(u.id, u.wrong);
  c.save("learn");
  c.state.undo = null;
  c.hideToast();
}

// The undo of "Learn again": the word's state exactly as it was.
export function undoReset(c: Ctx): void {
  const u = c.state.undo;
  if (u?.kind !== "reset") return;
  E.restoreWord(c.S.learn, u.id, u.saved);
  c.save("learn");
  c.state.undo = null;
  c.hideToast();
}
