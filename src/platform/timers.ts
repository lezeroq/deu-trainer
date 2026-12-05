// The browser's setTimeout / clearTimeout as the app's Timers (src/app/ports.ts).
import type { Timers } from "../app/ports.ts";

export const browserTimers: Timers = {
  after(ms, fn) {
    const id = setTimeout(fn, ms);
    return () => clearTimeout(id);
  },
};
