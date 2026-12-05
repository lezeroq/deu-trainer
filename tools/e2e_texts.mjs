// The text comparison of the browser test's two passes (the Parity checks of the phase-5 plan): the visible text of
// the page at each screenshot of the old page and of next.html must be the same. Shots of exercises whose text comes
// from a random draw (distractors, blanks, tiles, sentences) are skipped, and so are the shots whose text difference
// with main `make parity` accepts (an entry of ACCEPTED of kind "text"; the old page is main's app.js), each named
// with the entry's reason.
// Usage: node --import ./tools/ts-register.mjs tools/e2e_texts.mjs <old out> <next out>   (or `make e2e-run`, which
//   compares build/e2e and build/e2e/next); each holds the texts.json that tools/e2e.mjs writes
import fs from "node:fs";
import path from "node:path";
// the shots skipped (their text comes from a draw, or its difference is accepted) and the parts of a text masked in
// both passes, as in make parity
import { ACCEPTED, maskText, RANDOM_SHOTS } from "./parity.ts";

const [oldDir, nextDir] = process.argv.slice(2);
if (!oldDir || !nextDir) {
  console.log("usage: tools/e2e_texts.mjs <old out> <next out>");
  process.exit(2);
}
const read = (dir) => JSON.parse(fs.readFileSync(path.join(dir, "texts.json"), "utf8"));
const masked = (texts) => Object.fromEntries(Object.entries(texts).map(([k, v]) => [k, maskText(k, v)]));
const before = masked(read(oldDir));
const after = masked(read(nextDir));

// every shot of the next pass is one of the old pass's (the next pass is a prefix of the script)
const missing = Object.keys(after).filter((k) => !(k in before));
// search ignores a g flag's lastIndex, as judge does
const accepted = (k) => ACCEPTED.find((e) => e.kind === "text" && k.search(e.key) >= 0);
const skipped = Object.keys(after).filter((k) => k in before && !RANDOM_SHOTS.test(k) && accepted(k));
const keys = Object.keys(after).filter((k) => k in before && !RANDOM_SHOTS.test(k) && !accepted(k));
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
for (const k of skipped) console.log(`skipped ${k}: ${accepted(k).why} (${accepted(k).by})`);
console.log(`texts: ${keys.length} shots compared, ${diffs.length} differences, ${skipped.length} skipped as accepted`);
if (!keys.length) console.log("texts: no shot compared");
process.exit(diffs.length || missing.length || !keys.length ? 1 : 0);
