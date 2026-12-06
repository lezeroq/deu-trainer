// The app's clock, shiftable by whole days with ?debug (the `da1.shiftDays` helper and the debug screen). The shift
// is stored under SHIFT_KEY, read once when the clock is made and only with ?debug; storage that throws gives no
// shift, and a shift that cannot be stored still holds for the visit. A DebugClock is both of the app's ports
// Clock (deps.clock) and DebugShift (deps.debug, with ?debug).
import type { Clock, DebugShift } from "../app/ports.ts";
import type { KeyValue } from "../data/ports.ts";

export const SHIFT_KEY = "da1:debug:shift";

export interface DebugClock extends Clock, DebugShift {}

export function debugClock(kv: KeyValue, debug: boolean, realNow = () => Date.now()): DebugClock {
  let shiftDays = 0;
  try {
    if (debug) shiftDays = +(kv.getItem(SHIFT_KEY) || 0);
  } catch {
    /* no storage: no shift */
  }
  return {
    now: () => realNow() + shiftDays * 864e5,
    shiftDays: () => shiftDays,
    shift(n) {
      shiftDays += n;
      try {
        kv.setItem(SHIFT_KEY, String(shiftDays));
      } catch {
        /* ignore */
      }
    },
  };
}
