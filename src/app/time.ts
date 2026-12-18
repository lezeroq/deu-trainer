// Time tracking: the active time of the day on the ?debug-shiftable clock. ui calls `interacted` on pointerdown,
// keydown and input, which is also a use of the AI keys (their hour starts again); the shell calls `hidden` when the
// page is hidden.
import * as ST from "../domain/stats.ts";
import type { Ctx } from "./context.ts";

const SAVE_TIME_EVERY = 10_000; // the days are saved at most this often while the learner interacts

export interface Time {
  interacted(): void; // draws nothing, so it notifies nothing (the keys' wipe notifies: onLock)
}

// What the shell also gets: the hidden part of visibilitychange.
export interface TimeTracker extends Time {
  hidden(): void;
}

export function createTime(c: Ctx): TimeTracker {
  let lastInteraction = 0;
  let lastTimeSave = 0;
  let unsaved = false; // time added to the days since they were saved
  return {
    interacted() {
      c.deps.keys.touch();
      const n = c.deps.clock.now();
      const gap = ST.activeGap(lastInteraction, n);
      ST.addTime(c.S.days, c.today(), gap);
      lastInteraction = n;
      if (gap > 0) unsaved = true;
      if (unsaved && n - lastTimeSave > SAVE_TIME_EVERY) {
        lastTimeSave = n;
        unsaved = false;
        c.save("days");
        c.flush();
      }
    },
    // The page is hidden: what changed is saved, nothing when nothing did (DESIGN 21: another copy of the app may
    // have stored since), and the time away starts a new gap.
    hidden() {
      if (unsaved) c.save("days");
      unsaved = false;
      c.flush();
      lastInteraction = 0;
    },
  };
}
