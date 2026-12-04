// The memory model of the review schedule (docs/design/DESIGN.md, section 14): FSRS version 6 with its published
// default parameters. A port of the formulas of the reference implementation open-spaced-repetition/py-fsrs
// (fsrs/scheduler.py, version 6.3.4), under the MIT License; its copyright and permission notice:
//
//   Copyright (c) 2022 Open Spaced Repetition
//
//   Permission is hereby granted, free of charge, to any person obtaining a copy
//   of this software and associated documentation files (the "Software"), to deal
//   in the Software without restriction, including without limitation the rights
//   to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
//   copies of the Software, and to permit persons to whom the Software is
//   furnished to do so, subject to the following conditions:
//
//   The above copyright notice and this permission notice shall be included in all
//   copies or substantial portions of the Software.
//
//   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
//   IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
//   FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
//   AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
//   LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
//   OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
//   SOFTWARE.
//
// Ported: the 21 default parameters, recall, the interval for a target, the first state by grade, the stability
// and difficulty after a right and after a wrong review (with their clamps), the fuzz range. Not ported: the
// same-day (short-term) stability, learning and relearning steps, the optimiser.
// Pure: no DOM, no storage, no clock; randomness comes in as `rng`. Times are in days.
//
// A state is { S, D }: S the stability (the days after which the chance to recall is 90 %), D the difficulty
// (1..10). Grades: "again" (a wrong review), "hard", "good" (a right review), "easy".
import type { Rng } from "./types.ts";

export const W = Object.freeze([
  0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835, 0.0614, 0.2629, 1.6483,
  0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542,
] as const);
export const DECAY = -W[20];
export const FACTOR = 0.9 ** (1 / DECAY) - 1;
export const STABILITY_MIN = 0.001;
export const D_MIN = 1;
export const D_MAX = 10;
export const GRADES = Object.freeze({ again: 1, hard: 2, good: 3, easy: 4 });
export type GradeName = keyof typeof GRADES;
// A grade by name or by number (1..4); anything else throws.
export type Grade = GradeName | number;
// A memory state: S the stability in days, D the difficulty.
export interface Memory {
  S: number;
  D: number;
}
// The reference's fuzz: up to 0.15 a day of the interval between 2.5 and 7 days, 0.1 between 7 and 20, 0.05 above.
export const FUZZ_RANGES = Object.freeze([
  { start: 2.5, end: 7, factor: 0.15 },
  { start: 7, end: 20, factor: 0.1 },
  { start: 20, end: Infinity, factor: 0.05 },
]);

// Python's round(): halves go to the even neighbour (the reference rounds intervals with it).
export function roundHalfEven(x: number): number {
  const r = Math.round(x);
  return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r;
}

const grade = (g: Grade): number => {
  const n = typeof g === "number" ? g : GRADES[g];
  if (!(n >= 1 && n <= 4)) throw new Error(`unknown grade ${g}`);
  return n;
};
const clampD = (d: number): number => Math.min(Math.max(d, D_MIN), D_MAX);
const clampS = (s: number): number => Math.max(s, STABILITY_MIN);

// The chance to recall a word t days after its last review.
export function recall(t: number, S: number): number {
  return (1 + (FACTOR * Math.max(0, t)) / S) ** DECAY;
}

// The days after which recall falls to `target`: at least 1, at most `max`.
export function interval(S: number, target: number, max = Infinity): number {
  const days = roundHalfEven((S / FACTOR) * (target ** (1 / DECAY) - 1));
  return Math.min(Math.max(days, 1), max);
}

function initialD(g: number, clamp = true): number {
  const d = W[4] - Math.E ** (W[5] * (g - 1)) + 1;
  return clamp ? clampD(d) : d;
}

// The state after the first learning, by grade.
export function first(g: Grade): Memory {
  const n = grade(g);
  return { S: clampS(W[n - 1]!), D: initialD(n) };
}

function nextD(D: number, g: number): number {
  const damped = D + ((10 - D) * -(W[6] * (g - 3))) / 9;
  return clampD(W[7] * initialD(GRADES.easy, false) + (1 - W[7]) * damped);
}

function recallS(D: number, S: number, R: number, g: number): number {
  const hard = g === GRADES.hard ? W[15] : 1;
  const easy = g === GRADES.easy ? W[16] : 1;
  return S * (1 + Math.E ** W[8] * (11 - D) * S ** -W[9] * (Math.E ** ((1 - R) * W[10]) - 1) * hard * easy);
}

function forgetS(D: number, S: number, R: number): number {
  const long = W[11] * D ** -W[12] * ((S + 1) ** W[13] - 1) * Math.E ** ((1 - R) * W[14]);
  return Math.min(long, S / Math.E ** (W[17] * W[18]));
}

// A review t days after the last one: `right` is the grade "good", a wrong review "again" (or pass a grade).
// The stability is computed with the difficulty before the review, as in the reference.
export function review({ S, D }: Memory, t: number, right: boolean | Grade): Memory {
  const g = typeof right === "boolean" ? (right ? GRADES.good : GRADES.again) : grade(right);
  const R = recall(t, S);
  const S2 = clampS(g === GRADES.again ? forgetS(D, S, R) : recallS(D, S, R, g));
  return { S: S2, D: nextD(D, g) };
}

// The days a rest of `days` may be spread over: [lo, hi]; null below 2.5 days (no fuzz).
export function fuzzRange(days: number, max = Infinity): [number, number] | null {
  if (days < 2.5) return null;
  let delta = 1;
  for (const r of FUZZ_RANGES) delta += r.factor * Math.max(Math.min(days, r.end) - r.start, 0);
  let lo = Math.max(2, roundHalfEven(days - delta));
  const hi = Math.min(roundHalfEven(days + delta), max);
  lo = Math.min(lo, hi);
  return [lo, hi];
}

// A rest spread over its fuzz range, every whole day of it equally likely (rng gives floats in [0, 1)).
export function fuzz(days: number, rng: Rng, max = Infinity): number {
  const range = fuzzRange(days, max);
  if (!range) return days;
  const [lo, hi] = range;
  return Math.min(Math.floor(rng() * (hi - lo + 1) + lo), max);
}
