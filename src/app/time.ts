// Time tracking (app.js's interacted and the hidden part of its visibilitychange): the active time of the day on
// the ?debug-shiftable clock. ui calls `interacted` on pointerdown, keydown and input; the shell calls `hidden` when
// the page is hidden.
import * as ST from "../domain/stats.ts";
import type { Ctx } from "./context.ts";

const SAVE_TIME_EVERY = 10_000; // the days are saved at most this often while the learner interacts

export interface Time {
  interacted(): void; // draws nothing, so it notifies nothing
}

// What the shell also gets: the hidden part of visibilitychange.
export interface TimeTracker extends Time {
  hidden(): void;
}

export function createTime(c: Ctx): TimeTracker {
  let lastInteraction = 0;
  let lastTimeSave = 0;
  return {
    interacted() {
      const n = c.deps.clock.now();
      ST.addTime(c.S.days, c.today(), ST.activeGap(lastInteraction, n));
      lastInteraction = n;
      if (n - lastTimeSave > SAVE_TIME_EVERY) {
        lastTimeSave = n;
        c.save("days");
      }
    },
    // The page is hidden: the progress is saved and the time away starts a new gap.
    hidden() {
      c.save("days", "learn");
      lastInteraction = 0;
    },
  };
}
