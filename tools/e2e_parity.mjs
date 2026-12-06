// The parity comparison (Decisions 3 and 4 of the phase-6 plan): a run of the browser test against main's build with a
// run against the branch's build (`tools/e2e.mjs`, E2E_STILL; the first with E2E_REF), shot by shot, with the rules of
// tools/parity.ts. Each screenshot pair (by key, `name#k`, so that a shot more or less in one run moves no other pair;
// on one side only: `missing`) is equal when the files are the same bytes; else by its method: `pixels` decodes both in
// headless Chrome, fills the version's mask rectangles of both runs with one colour in both and counts the pixels that
// differ (a size difference is one); `layout` compares the boxes (layoutDiff). A shot with a difference gets
// diff/<file>: main, next, and next with the differing pixels in red, side by side (named after main's file). The texts
// outside RANDOM_SHOTS, with maskText (`text`; each run's own version masked where its glyphs are; a text that one run
// recorded and the other did not), each problem of one run that the other has not (`check`), and the ?debug readings of
// da1.json when a run has them (`da1`). It writes <report dir>/report.md (open, for the owner, accepted; then the stale
// entries of ACCEPTED) and exits 1 while a difference is open or an entry is stale, or when no shot was compared.
// Usage: node --import ./tools/ts-register.mjs tools/e2e_parity.mjs <main out> <next out> <report dir>
//   (or `make parity`); PARITY_MAIN names main's commit in the report; CHROME the browser, as for tools/e2e.mjs.
/* global createImageBitmap, OffscreenCanvas, ImageData -- comparePngs runs in the page */
import puppeteer from "puppeteer-core";
import fs from "node:fs";
import path from "node:path";
import { ACCEPTED, judge, layoutDiff, maskText, maskVersion, method, pairShots, RANDOM_SHOTS } from "./parity.ts";

const [MAIN, NEXT, REPORT] = process.argv.slice(2);
if (!MAIN || !NEXT || !REPORT) {
  console.log("usage: tools/e2e_parity.mjs <main out> <next out> <report dir>");
  process.exit(2);
}
const CHROME = process.env.CHROME || "/usr/bin/google-chrome";
const DIFF = path.join(REPORT, "diff");
fs.rmSync(DIFF, { recursive: true, force: true });
fs.mkdirSync(DIFF, { recursive: true });

const json = (dir, file, absent) => {
  const f = path.join(dir, file);
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : absent;
};
const run = (dir) => ({
  files: fs.readdirSync(dir),
  texts: json(dir, "texts.json", {}),
  layouts: json(dir, "layout.json", {}),
  problems: json(dir, "problems.json", []),
  da1: json(dir, "da1.json", undefined),
});
const main = run(MAIN);
const next = run(NEXT);

/* ---------------- the pixels, in headless Chrome ---------------- */

// In the page: decodes both PNGs, fills `masks` (image coordinates) in both with one colour, counts the pixels that
// differ (outside the smaller image every pixel differs) and, when any do, draws main, next and next with the
// differing pixels in red side by side, as a PNG in base64.
async function comparePngs({ a, b, masks }) {
  const decode = async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }), {
      colorSpaceConversion: "none",
      premultiplyAlpha: "none",
    });
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0);
    // the canvas clips a rectangle that lies (partly) outside the image
    ctx.fillStyle = "#ff00ff";
    for (const r of masks) ctx.fillRect(r.x, r.y, r.w, r.h);
    return {
      canvas,
      w: bitmap.width,
      h: bitmap.height,
      data: ctx.getImageData(0, 0, bitmap.width, bitmap.height).data,
    };
  };
  const [p, q] = [await decode(a), await decode(b)];
  const w = Math.max(p.w, q.w);
  const h = Math.max(p.h, q.h);
  const red = new ImageData(w, h);
  let count = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      const inP = x < p.w && y < p.h;
      const inQ = x < q.w && y < q.h;
      const i = (y * p.w + x) * 4;
      const j = (y * q.w + x) * 4;
      const same =
        inP &&
        inQ &&
        p.data[i] === q.data[j] &&
        p.data[i + 1] === q.data[j + 1] &&
        p.data[i + 2] === q.data[j + 2] &&
        p.data[i + 3] === q.data[j + 3];
      if (!same) {
        count++;
        red.data.set([255, 0, 0, 255], o);
      } else {
        // next, faded, so that the red stands out
        for (let c = 0; c < 3; c++) red.data[o + c] = 255 - Math.round((255 - q.data[j + c]) * 0.35);
        red.data[o + 3] = 255;
      }
    }
  const size = { count, main: `${p.w}×${p.h}`, next: `${q.w}×${q.h}` };
  if (!count) return size;
  const gap = 8;
  const out = new OffscreenCanvas(p.w + q.w + w + 2 * gap, h);
  const ctx = out.getContext("2d");
  ctx.fillStyle = "#808080";
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(p.canvas, 0, 0);
  ctx.drawImage(q.canvas, p.w + gap, 0);
  ctx.putImageData(red, p.w + q.w + 2 * gap, 0);
  const png = new Uint8Array(await (await out.convertToBlob({ type: "image/png" })).arrayBuffer());
  let s = "";
  for (let k = 0; k < png.length; k += 0x8000) s += String.fromCharCode(...png.subarray(k, k + 0x8000));
  return { ...size, image: btoa(s) };
}

let browser;
let page;
// The pixels of the shot `key` (main's file `file`, next's `nextFile`) compared with the mask rectangles of both runs;
// writes diff/<file> when they differ.
async function pixels(key, file, nextFile) {
  if (!page) {
    browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox"] });
    page = await browser.newPage();
  }
  // a run's masks are in page coordinates: a viewport shot's image starts at the scroll, a full-page one at 0
  const masks = [main, next].flatMap(({ layouts }) => {
    const l = layouts[key];
    if (!l) return [];
    return l.masks.map((r) => (l.full ? r : { ...r, x: r.x - l.scrollX, y: r.y - l.scrollY }));
  });
  const b64 = (dir, f) => fs.readFileSync(path.join(dir, f)).toString("base64");
  const r = await page.evaluate(comparePngs, { a: b64(MAIN, file), b: b64(NEXT, nextFile), masks });
  if (r.image) fs.writeFileSync(path.join(DIFF, file), Buffer.from(r.image, "base64"));
  return { count: r.count, sizes: r.main === r.next ? "" : `, main ${r.main}, next ${r.next}`, image: r.image };
}

/* ---------------- the differences ---------------- */

const diffs = [];
// the screenshot files of each shot, for the report: "12-home.png", or both when the runs number it differently;
// the image of a shot with a difference is named after main's file
const fileOf = new Map();
const imageOf = new Map();
const count = { pixels: 0, layout: 0 };
for (const { key, main: file, next: nextFile } of pairShots(main.files, next.files)) {
  fileOf.set(key, !file || !nextFile || file === nextFile ? (file ?? nextFile) : `main ${file}, next ${nextFile}`);
  if (!file || !nextFile) {
    diffs.push({ kind: "missing", key, detail: `${file ?? nextFile} only in ${file ? "main's" : "next's"} run` });
    continue;
  }
  imageOf.set(key, file);
  // the texts with each run's own version masked where the run masks its glyphs (the builds' versions differ)
  const textOf = ({ texts, layouts }) => {
    const l = layouts[key];
    return texts[key] === undefined ? undefined : maskVersion(texts[key], l?.masks ?? [], l?.version ?? "");
  };
  const [ta, tb] = [textOf(main), textOf(next)];
  const how = main.layouts[key] && next.layouts[key] ? method(key, ta, tb) : "pixels";
  count[how]++;
  const image = `diff/${file}`;
  // a text recorded in one run only: the two runs' scripts differ there (a shot without a record in either run
  // has no text to compare)
  if ((ta === undefined) !== (tb === undefined))
    diffs.push({ kind: "text", key, detail: `text only in ${ta === undefined ? "next's" : "main's"} run` });
  // the texts outside RANDOM_SHOTS, their random parts masked (maskText)
  if (ta !== undefined && tb !== undefined && !RANDOM_SHOTS.test(key) && maskText(key, ta) !== maskText(key, tb)) {
    const a = maskText(key, ta).split("\n");
    const b = maskText(key, tb).split("\n");
    const i = a.findIndex((line, j) => line !== b[j]);
    const at = i < 0 ? a.length : i;
    const detail = `line ${at + 1}: main ${JSON.stringify(a[at] ?? null)}, next ${JSON.stringify(b[at] ?? null)}`;
    diffs.push({ kind: "text", key, detail });
  }
  if (fs.readFileSync(path.join(MAIN, file)).equals(fs.readFileSync(path.join(NEXT, nextFile)))) continue;
  if (how === "pixels") {
    const r = await pixels(key, file, nextFile);
    if (r.count) diffs.push({ kind: "pixels", key, detail: `${r.count} pixels differ${r.sizes}`, image });
  } else {
    const lines = layoutDiff(main.layouts[key].boxes, next.layouts[key].boxes);
    if (lines.length) {
      const r = await pixels(key, file, nextFile);
      diffs.push({ kind: "layout", key, detail: lines.join("\n"), ...(r.image ? { image } : {}) });
    }
  }
}
// a text difference shows in the shot's image, when it has one (named after main's file)
const images = new Set(fs.readdirSync(DIFF));
for (const d of diffs) {
  const file = imageOf.get(d.key);
  if (d.kind === "text" && images.has(file)) d.image = `diff/${file}`;
}
await browser?.close();

// the checks: each problem of one run that the other has not (as many times as it is missing)
const unmatched = (a, b) => {
  const left = [...b];
  return a.filter((p) => {
    const i = left.indexOf(p);
    if (i >= 0) left.splice(i, 1);
    return i < 0;
  });
};
for (const p of unmatched(main.problems, next.problems))
  diffs.push({ kind: "check", key: p, detail: "a problem of main's run only" });
for (const p of unmatched(next.problems, main.problems))
  diffs.push({ kind: "check", key: p, detail: "a problem of next's run only" });

// ?debug's readings (da1.json, Task 6), key by key, at the first character that differs
if (main.da1 !== undefined || next.da1 !== undefined) {
  const [a, b] = [main.da1 ?? {}, next.da1 ?? {}];
  const text = (v) => (typeof v === "string" ? v : JSON.stringify(v));
  for (const key of [...new Set([...Object.keys(a), ...Object.keys(b)])]) {
    if (!(key in a) || !(key in b)) {
      diffs.push({ kind: "da1", key, detail: `only in ${key in a ? "main's" : "next's"} run` });
      continue;
    }
    const [s, t] = [text(a[key]), text(b[key])];
    if (s === t) continue;
    let i = 0;
    while (s[i] === t[i]) i++;
    const around = (v) => JSON.stringify(v.slice(Math.max(0, i - 20), i + 40));
    diffs.push({ kind: "da1", key, detail: `at character ${i + 1}: main ${around(s)}, next ${around(t)}` });
  }
}

/* ---------------- the report ---------------- */

const sorted = judge(diffs, ACCEPTED);
const shots = count.pixels + count.layout;
const line =
  `parity: ${shots} shots (${count.pixels} by pixels, ${count.layout} by layout), ${sorted.open.length} open, ` +
  `${sorted.accepted.length} accepted, ${sorted.owner.length} for the owner, ${sorted.stale.length} stale`;
const item = (d) => {
  const [first, ...rest] = d.detail.split("\n");
  const file = fileOf.has(d.key) && d.kind !== "check" && d.kind !== "da1" ? ` (${fileOf.get(d.key)})` : "";
  return [
    `- **${d.kind}** \`${d.key}\`${file}: ${first}${d.image ? ` [image](${d.image})` : ""}`,
    ...rest.map((l) => `  - ${l}`),
  ].join("\n");
};
const entry = (e) => `\`${e.kind}\` \`${e.key}\`: ${e.why} (${e.by})`;
const list = (title, items) => [`## ${title} (${items.length})`, "", ...(items.length ? items : ["None."]), ""];
const report = [
  "# Parity: main and the branch",
  "",
  `main: ${process.env.PARITY_MAIN || "(commit not given)"}, its run ${MAIN}; the branch's run ${NEXT}.`,
  "",
  line,
  "",
  ...list("Open", sorted.open.map(item)),
  ...list(
    "For the owner",
    sorted.owner.map(([d, e]) => `${item(d)}\n  - ${e.why}`),
  ),
  ...list(
    "Accepted",
    sorted.accepted.map(([d, e]) => `${item(d)}\n  - accepted: ${e.why} (${e.by})`),
  ),
  ...list(
    "Stale entries of ACCEPTED",
    sorted.stale.map((e) => `- ${entry(e)}`),
  ),
].join("\n");
fs.writeFileSync(path.join(REPORT, "report.md"), report);

for (const d of sorted.open) console.log(`open: ${d.kind} ${d.key}: ${d.detail.split("\n")[0]}`);
for (const e of sorted.stale) console.log(`stale: ${entry(e)}`);
if (!shots) console.log(`no shot compared: ${MAIN} and ${NEXT} have no screenshot in both`);
console.log(`report: ${path.join(REPORT, "report.md")}`);
console.log(line);
process.exit(sorted.open.length || sorted.stale.length || !shots ? 1 : 0);
