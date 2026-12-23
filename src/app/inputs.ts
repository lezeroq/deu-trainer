// What the learner builds an answer from before "check", changed in place on the exercise: level 2's blanks (a
// vowel key, a blank tapped, Backspace), the letter tiles of levels 3 and 4 (a tile, a slot tapped) and a sentence
// card's word order (a tile, a slot tapped). The edits and the rules over them are plain functions of the exercise:
// whether "check" can be pressed yet (checkable) and, once answered, which places are right (marks). The commands
// apply an edit to the exercise on the screen and end with the change signal; one that changes nothing draws nothing.
import * as X from "../domain/exercises.ts";
import type { Ctx } from "./context.ts";
import type { Exercise, Order, Tiles, Vowels } from "./exercise.ts";
import type { Flow } from "./flow.ts";
import type { Run } from "./run.ts";

export type Inputs = Pick<Run, "vowel" | "vblank" | "clearVowel" | "tile" | "slot" | "orderTile" | "orderSlot">;

// An index of a button that is there: one of `n`.
const has = (i: number, n: number): boolean => Number.isInteger(i) && i >= 0 && i < n;

// A letter goes into the selected blank, in the case of the letter it stands for, and the selection moves on to the
// next empty one. Only the letters of its keys; false when nothing changed.
export function fillVowel(v: Vowels, ch: string): boolean {
  if (!v.options.includes(ch)) return false;
  const at = v.sel ?? X.nextEmpty(v.filled);
  if (at == null) return false;
  const own = v.chars[v.blanks[at]!]!;
  v.filled[at] = own === own.toLowerCase() ? ch : ch.toUpperCase();
  v.sel = X.nextEmpty(v.filled, at);
  return true;
}
// A blank tapped: a filled one is cleared and selected (one tap to change one's mind), an empty one selected.
export function pickBlank(v: Vowels, i: number): boolean {
  if (!has(i, v.blanks.length)) return false;
  v.filled[i] = null;
  v.sel = i;
  return true;
}
// Backspace: the filled blank before the selection (or the last one) is cleared and selected.
export function clearVowel(v: Vowels): boolean {
  const before = v.sel ?? v.filled.length;
  for (let i = before - 1; i >= 0; i--)
    if (v.filled[i] != null) {
      v.filled[i] = null;
      v.sel = i;
      return true;
    }
  return false;
}
// A letter tile goes into the first free slot (a used tile is disabled).
export function placeTile(tl: Tiles, id: number): boolean {
  if (!tl.tiles.some((t) => t.id === id) || tl.used.includes(id)) return false;
  const slot = tl.used.findIndex((x, i) => x === null && tl.slots[i] === null);
  if (slot < 0) return false;
  tl.used[slot] = id;
  return true;
}
// A slot of the word's letters with a tile in it gives the tile back (an empty one is disabled, a fixed character
// no button).
export function freeSlot(tl: Tiles, i: number): boolean {
  if (!has(i, tl.slots.length) || tl.slots[i] !== null || tl.used[i] === null) return false;
  tl.used[i] = null;
  return true;
}
// A sentence's word tile goes into the first empty slot (a placed tile is used up).
export function placeWord(o: Order, i: number): boolean {
  if (!has(i, o.tiles.length) || o.used.includes(i)) return false;
  const slot = o.used.indexOf(null);
  if (slot < 0) return false;
  o.used[slot] = i;
  return true;
}
// A filled slot of the word order gives its tile back (an empty slot is disabled).
export function freeWord(o: Order, i: number): boolean {
  if (!has(i, o.used.length) || o.used[i] === null) return false;
  o.used[i] = null;
  return true;
}

// Whether "check" can be pressed yet: level 2 once a letter is in, levels 3 and 4 once every slot is filled, a
// sentence's word order once every tile is placed. Every other exercise has no such rule (a typed answer's empty
// field gets a note instead).
export function checkable(ex: Exercise): boolean {
  switch (ex.screen) {
    case "2":
      return ex.vowels.filled.some((x) => x != null);
    case "3":
    case "4":
      return ex.tiles.used.every((x, i) => x !== null || ex.tiles.slots[i] !== null);
    case "so":
      return !ex.order.used.includes(null);
    default:
      return true;
  }
}

// The marks of an answered exercise, right (true) or wrong (false) by place, as its answer was judged: level 2 by
// blank (null: left empty, its letter shown), levels 3 and 4 by character of the word (null: a fixed one), a
// sentence's word order by slot (null: an empty one). null for an exercise without marks.
export function marksOf(ex: Exercise): (boolean | null)[] | null {
  switch (ex.screen) {
    case "2":
      return X.judgeBlanks(ex.vowels.filled, ex.vowels.need).marks;
    case "3":
    case "4":
      return X.tileMarks(ex.tiles, ex.tiles.used);
    case "so":
      return X.orderMarks(
        ex.order.used.map((k) => (k === null ? null : ex.order.tiles[k]!)),
        ex.word.w,
      );
    default:
      return null;
  }
}

export function createInputs(c: Ctx, flow: Flow): Inputs {
  const { hub } = c;
  const { asked } = flow;
  // an edit of the exercise on the screen: the change signal when it changed something
  const edit = <T>(part: T | undefined, change: (part: T) => boolean): void => {
    if (part && change(part)) hub.changed();
  };
  return {
    vowel: (ch) => edit(asked("2")?.vowels, (v) => fillVowel(v, ch)),
    vblank: (i) => edit(asked("2")?.vowels, (v) => pickBlank(v, i)),
    clearVowel: () => edit(asked("2")?.vowels, clearVowel),
    tile: (id) => edit(asked("3", "4")?.tiles, (tl) => placeTile(tl, id)),
    slot: (i) => edit(asked("3", "4")?.tiles, (tl) => freeSlot(tl, i)),
    orderTile: (i) => edit(asked("so")?.order, (o) => placeWord(o, i)),
    orderSlot: (i) => edit(asked("so")?.order, (o) => freeWord(o, i)),
  };
}
