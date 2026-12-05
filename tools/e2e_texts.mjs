// The text comparison of the browser test's two passes (the Parity checks of the phase-5 plan): the visible text of
// the page at each screenshot of the old page and of next.html must be the same. Shots of exercises whose text comes
// from a random draw (distractors, blanks, tiles, sentences) are skipped.
// Usage: node --import ./tools/ts-register.mjs tools/e2e_texts.mjs <old out> <next out>   (or `make e2e-run`, which
//   compares build/e2e and build/e2e/next); each holds the texts.json that tools/e2e.mjs writes
import fs from "node:fs";
import path from "node:path";

const RANDOM_SHOTS =
  /^(dark-)?(level[1-5]|random|drill-|forms-(choice|typing|gap|hint)|keyboard-|dont-know|review|wrong)/;
// The parts of a shot's text that come from a random draw, masked in both passes: "I know this" spreads the word's
// rest at random (2–4 days), which its toast says; a drill topic's items last answered wrong depend on the drills
// drawn before.
const MASKS = [
  [/^(dark-)?level0-know-toast#/, /(вернётся через) \d+ \S+/g, "$1 …"],
  [/^(dark-)?drills-both#/, /(с ошибкой:) \d+/g, "$1 …"],
];
const mask = (k, s) => MASKS.reduce((v, [key, part, by]) => (key.test(k) ? v.replace(part, by) : v), s);

const [oldDir, nextDir] = process.argv.slice(2);
if (!oldDir || !nextDir) {
  console.log("usage: tools/e2e_texts.mjs <old out> <next out>");
  process.exit(2);
}
const read = (dir) => JSON.parse(fs.readFileSync(path.join(dir, "texts.json"), "utf8"));
const masked = (texts) => Object.fromEntries(Object.entries(texts).map(([k, v]) => [k, mask(k, v)]));
const before = masked(read(oldDir));
const after = masked(read(nextDir));

// every shot of the next pass is one of the old pass's (the next pass is a prefix of the script)
const missing = Object.keys(after).filter((k) => !(k in before));
const keys = Object.keys(after).filter((k) => k in before && !RANDOM_SHOTS.test(k));
const diffs = [];
for (const k of keys) {
  if (before[k] === after[k]) continue;
  const a = before[k].split("\n");
  const b = after[k].split("\n");
  const i = a.findIndex((line, j) => line !== b[j]);
  const at = i < 0 ? a.length : i;
  diffs.push(
    `${k}, line ${at + 1}:\n  old:  ${JSON.stringify(a[at] ?? null)}\n  next: ${JSON.stringify(b[at] ?? null)}`,
  );
}
for (const d of diffs) console.log(d);
for (const k of missing) console.log(`${k}: not in the old pass`);
console.log(`texts: ${keys.length} shots compared, ${diffs.length} differences`);
if (!keys.length) console.log("texts: no shot compared");
process.exit(diffs.length || missing.length || !keys.length ? 1 : 0);
