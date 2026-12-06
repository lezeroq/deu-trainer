// A printable list of the verbs of a word set (A4, black on white): regular verbs with their translation, the
// verbs that change their stem vowel (by pattern, with du and er), then the rest with all their forms. The
// classification is the app's own (src/domain/forms.ts).
// Usage: node --import ./tools/ts-register.mjs tools/verbs_pdf.mjs <set file> <out.pdf>
//        (the .ts hook, as the Makefile's NODE; CHROME=/path/to/chrome if not /usr/bin/google-chrome)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import puppeteer from "puppeteer-core";
import * as F from "../src/domain/forms.ts";
import { parseSet, titleText } from "../src/domain/sets.ts";

const [file, out] = process.argv.slice(2);
if (!file || !out) {
  console.log("usage: node --import ./tools/ts-register.mjs tools/verbs_pdf.mjs <set file> <out.pdf>");
  process.exit(2);
}
const res = parseSet(fs.readFileSync(file, "utf8"));
if (!res.set) {
  console.error(`${file} does not pass the set check: ${JSON.stringify(res.problems)}`);
  process.exit(1);
}
const set = res.set;
const verbs = set.words.filter((w) => F.isFormsWord(w));
const regular = verbs.filter((w) => F.isRegularVerb(w));
const vowel = verbs.filter((w) => !F.isRegularVerb(w) && F.vowelChange(w));
const rest = verbs.filter((w) => !F.isRegularVerb(w) && !F.vowelChange(w));

const esc = (s) =>
  String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const de = (s) => `<b lang="de">${esc(s)}</b>`;
const ru = (s) => `<span lang="ru">${esc(s)}</span>`;
const form = (w, slot) => (w.conj[slot] ? de(w.conj[slot]) : "");

// regular verbs: two columns of infinitive – translation
const half = Math.ceil(regular.length / 2);
const regRows = Array.from({ length: half }, (_, i) => {
  const cell = (w) => (w ? `<td>${de(w.w)}</td><td class="ru">${ru(w.ru)}</td>` : "<td></td><td></td>");
  return `<tr>${cell(regular[i])}<td class="gap"></td>${cell(regular[half + i])}</tr>`;
}).join("");

const patterns = [...new Set(vowel.map((w) => F.vowelChange(w).pattern))];
const vowelRows = patterns
  .map((p) => {
    const ws = vowel.filter((w) => F.vowelChange(w).pattern === p);
    return `<tr class="sub"><th colspan="4">${esc(p)}</th></tr>${ws
      .map(
        (w) =>
          `<tr><td>${de(w.w)}</td><td class="ru">${ru(w.ru)}</td><td>${form(w, "du")}</td><td>${form(w, "er")}</td></tr>`,
      )
      .join("")}`;
  })
  .join("");

const restRows = rest
  .map(
    (w) =>
      `<tr><td>${de(w.w)}</td><td class="ru">${ru(w.ru)}</td>${F.SLOTS.map((s) => `<td>${form(w, s)}</td>`).join("")}</tr>`,
  )
  .join("");

const title = titleText(set.title, "ru", set.id);
const html = `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
  @page { size: A4 portrait; margin: 14mm 13mm; }
  * { box-sizing: border-box; }
  body { margin: 0; color: #000; background: #fff; font: 11pt/1.3 "DejaVu Sans", "Liberation Sans", Arial, sans-serif; }
  h1 { font-size: 13pt; margin: 0 0 4mm; }
  h2 { font-size: 12pt; margin: 5mm 0 1.5mm; break-after: avoid; }
  table { border-collapse: collapse; width: 100%; }
  th, td { text-align: left; padding: 0.9mm 2mm 0.9mm 0; vertical-align: baseline; border-bottom: 0.3pt solid #999; }
  thead th { font-weight: normal; font-size: 9.5pt; border-bottom: 0.6pt solid #000; }
  tr { break-inside: avoid; }
  td.ru { font-weight: normal; }
  td.gap { width: 6mm; border-bottom: 0; }
  tr.sub th { font-size: 11pt; padding-top: 2.5mm; border-bottom: 0.6pt solid #000; }
  b { font-weight: 700; }
</style></head><body>
<h1>${esc(title)}: глаголы</h1>
<h2>Правильные</h2>
<table><tbody>${regRows}</tbody></table>
<h2>Со сменой гласной</h2>
<table><thead><tr><th></th><th></th><th>du</th><th>er/sie/es</th></tr></thead><tbody>${vowelRows}</tbody></table>
<h2>Остальные</h2>
<table><thead><tr><th></th><th></th>${F.SLOTS.map((s) => `<th>${esc(F.SLOT_LABEL[s])}</th>`).join("")}</tr></thead><tbody>${restRows}</tbody></table>
</body></html>`;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "verbs-pdf-"));
const htmlFile = path.join(tmp, "verbs.html");
fs.writeFileSync(htmlFile, html);
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || "/usr/bin/google-chrome",
  headless: true,
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage();
  await page.goto("file://" + htmlFile, { waitUntil: "load" });
  await page.pdf({ path: out, format: "A4", printBackground: false, preferCSSPageSize: true });
} finally {
  await browser.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(
  `${out}: ${regular.length} regular, ${vowel.length} with a vowel change (${patterns.join(", ")}), ${rest.length} others`,
);
