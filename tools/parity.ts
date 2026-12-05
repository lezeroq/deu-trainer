// The comparison of two runs of the browser test (Decisions 3 and 4 of the phase-6 plan): a run against main's
// build and a run against next.html, shot by shot. Pure: tools/e2e_parity.mjs reads the runs, decodes the images
// and writes the report; tools/e2e_texts.mjs compares the texts of the branch's two pages with RANDOM_SHOTS and
// maskText. Tested by tools/parity.test.ts.

/** The shots of exercises whose text comes from a random draw (distractors, blanks, tiles, sentences). */
export const RANDOM_SHOTS =
  /^(dark-)?(level[1-5]|random|drill-|forms-(choice|typing|gap|hint)|keyboard-|dont-know|review|wrong)/;
// The parts of a shot's text that come from a random draw, masked in both runs: "I know this" spreads the word's
// rest at random (2–4 days), which its toast says; a drill topic's items last answered wrong depend on the drills
// drawn before.
export const MASKS: readonly (readonly [key: RegExp, part: RegExp, by: string])[] = [
  [/^(dark-)?level0-know-toast#/, /(вернётся через) \d+ \S+/g, "$1 …"],
  [/^(dark-)?drills-both#/, /(с ошибкой:) \d+/g, "$1 …"],
];

/** The text of the shot `key` with the parts that MASKS names for it masked. */
export function maskText(key: string, text: string): string {
  return MASKS.reduce((v, [shot, part, by]) => (key.search(shot) >= 0 ? v.replace(part, by) : v), text);
}

/**
 * A shot's text with the version masked where the run masks its glyphs (`masks`, Decision 12): the two builds'
 * versions differ, 10 hex characters each, and a suffix such as "-2" stays.
 */
export function maskVersion(text: string, masks: readonly Rect[]): string {
  return masks.length ? text.replace(/\b[0-9a-f]{10}\b/g, "<version>") : text;
}

/**
 * The key of each screenshot `NN-name.png` of a run, as texts.json and layout.json have it: "name#k" for the k-th
 * shot of that name, in the order of the numbers. Files of another shape (zz-failure.png) have none.
 */
export function shotKeys(files: readonly string[]): Map<string, string> {
  const shots = files.flatMap((file) => {
    const m = /^(\d+)-(.+)\.png$/.exec(file);
    return m ? [{ file, n: Number(m[1]), name: m[2] ?? "" }] : [];
  });
  shots.sort((a, b) => a.n - b.n);
  const seen = new Map<string, number>();
  const keys = new Map<string, string>();
  for (const { file, name } of shots) {
    const k = (seen.get(name) ?? 0) + 1;
    seen.set(name, k);
    keys.set(file, `${name}#${k}`);
  }
  return keys;
}

/** A rectangle in whole pixels. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** A visible element at a shot (tools/e2e.mjs, layoutOf): its key, its text (80 characters), its box in the page. */
export interface Box extends Rect {
  key: string;
  text: string;
}
/** A shot's record in layout.json: a full-page shot or the viewport at the scroll, the boxes, the version's masks. */
export interface Layout {
  full: boolean;
  scrollX: number;
  scrollY: number;
  boxes: Box[];
  masks: Rect[];
}

/** A box's key without Svelte's scoping classes (`.svelte-1abc2de`). */
const unscoped = (key: string): string => key.replace(/\.svelte-[a-z0-9]+(?=[.[]|$)/g, "");
const quoted = (text: string): string => JSON.stringify(text.length > 30 ? text.slice(0, 29) + "…" : text);
const named = (b: Box | undefined): string => (b ? `${unscoped(b.key)} ${quoted(b.text)}` : "(none)");

/**
 * How the layout `b` differs from `a` (Decision 3), a line each; empty: the same layout. The same keys in the same
 * order (Svelte's classes dropped), else one line at the first key that differs; then each pair has `y` and `h`
 * within 1 px, and `x` and `w` within 1 px unless their texts differ.
 */
export function layoutDiff(a: readonly Box[], b: readonly Box[]): string[] {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const [p, q] = [a[i], b[i]];
    if (!p || !q || unscoped(p.key) !== unscoped(q.key))
      return [`element ${i + 1}: main ${named(p)}, next ${named(q)}`];
  }
  const lines: string[] = [];
  a.forEach((p, i) => {
    const q = b[i] as Box;
    const sameText = p.text === q.text;
    const fields: (keyof Rect)[] = sameText ? ["x", "y", "w", "h"] : ["y", "h"];
    const moves = fields.filter((f) => Math.abs(p[f] - q[f]) > 1).map((f) => `${f} ${p[f]} → ${q[f]}`);
    if (moves.length)
      lines.push(`element ${i + 1}, ${named(p)}${sameText ? "" : ` (next ${quoted(q.text)})`}: ${moves.join(", ")}`);
  });
  return lines;
}

/**
 * How the shot `key` is compared (Decision 3): by its layout only when the texts differ and the shot is one of
 * RANDOM_SHOTS or its texts are the same after the masks; else by its pixels (also when a run has no text for it).
 */
export function method(key: string, textA: string | undefined, textB: string | undefined): "pixels" | "layout" {
  if (textA === undefined || textB === undefined || textA === textB) return "pixels";
  return key.search(RANDOM_SHOTS) >= 0 || maskText(key, textA) === maskText(key, textB) ? "layout" : "pixels";
}

export type Kind = "missing" | "pixels" | "layout" | "text" | "check" | "da1";
/** A difference between the runs: of a shot (`key` "name#k"), a check (the problem) or a ?debug reading (Task 6). */
export interface Difference {
  kind: Kind;
  key: string;
  detail: string;
  /** the side-by-side image, under the report's folder */
  image?: string;
}
/**
 * A difference accepted (Decision 4): of `kind`, whose key matches `key`; `by` is `IMPLEMENTATION: <section>,
 * "<first words of the bullet>"`, `owner: pending` (the owner's list) or `owner: <date>`.
 */
export interface Accepted {
  kind: Kind;
  key: RegExp;
  why: string;
  by: string;
}

/** The differences accepted so far; each must match one, or it is stale. */
export const ACCEPTED: readonly Accepted[] = [];

/**
 * The differences sorted (Decision 4): open (no entry of `accepted` matches), for the owner (the first matching
 * entry is `owner: pending`), accepted (any other matching entry); and the entries that match nothing (stale).
 */
export function judge(
  diffs: readonly Difference[],
  accepted: readonly Accepted[],
): { open: Difference[]; owner: [Difference, Accepted][]; accepted: [Difference, Accepted][]; stale: Accepted[] } {
  const result = {
    open: [] as Difference[],
    owner: [] as [Difference, Accepted][],
    accepted: [] as [Difference, Accepted][],
    stale: [] as Accepted[],
  };
  const used = new Set<Accepted>();
  for (const d of diffs) {
    // search ignores a g flag's lastIndex: an entry matches the same way every time
    const entry = accepted.find((e) => e.kind === d.kind && d.key.search(e.key) >= 0);
    if (!entry) result.open.push(d);
    else {
      used.add(entry);
      (entry.by === "owner: pending" ? result.owner : result.accepted).push([d, entry]);
    }
  }
  result.stale = accepted.filter((e) => !used.has(e));
  return result;
}
