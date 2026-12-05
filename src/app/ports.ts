// What the app needs from the browser (docs/design/ARCHITECTURE.md, Layers): src/platform/ and src/main.ts
// implement these, the tests give stand-ins. Page visibility, pointer and keyboard events are no ports: ui calls
// the app's commands for them.

// The time in ms since the epoch: real time, or the ?debug clock shifted by days (src/platform/clock.ts).
export interface Clock {
  now(): number;
}

// The ?debug shift of the clock in whole days: the debug screen and `da1.shiftDays` (src/platform/clock.ts).
export interface DebugShift {
  shiftDays(): number;
  shift(n: number): void;
}

// A timer: `fn` runs once after `ms`; the result cancels it (setTimeout / clearTimeout).
export interface Timers {
  after(ms: number, fn: () => void): () => void;
}

// Speaking German: the German voice of the browser, found as app.js's findVoice finds it; without one `speak` does
// nothing. `onVoicesChanged`: the browser's list of voices changed (voiceschanged).
export interface Speech {
  hasVoice(): boolean;
  speak(text: string): void;
  onVoicesChanged(fn: () => void): void;
}

// The service worker: whether one is registered, a check for a new version, and the reload into a waiting one.
export interface Updates {
  registered(): boolean;
  update(): void;
  apply(): void;
}

// A file the learner chose (a File): a set file or a backup.
export interface PickedFile {
  name: string;
  size: number;
  text(): Promise<string>;
}

export type { Rng } from "../domain/types.ts";
