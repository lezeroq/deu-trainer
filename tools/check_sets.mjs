// Checks word set files with the app's own check (app/js/sets.js), as the app does when a set is added.
// Usage: node tools/check_sets.mjs <file.json>...   (`make check-sets` checks sets/*.json)
// Prints one line per file (problems indented below it) and exits 1 if any file is rejected. Warnings (the file
// loads) are printed too: unknown fields, and examples of a verb with forms whose marks spell none of its forms.
import fs from "node:fs";
import { parseSet } from "../app/js/sets.js";
import { setLang, t } from "../app/js/i18n.js";

setLang("en");
const WARN = {
  unknownField: (w) => `unknown field "${w.field}" (ignored)`,
  unknownGroupField: (w) => `group ${w.n}: unknown field "${w.field}" (ignored)`,
  unknownWordField: (w) => `words: unknown field "${w.field}" (ignored)`,
  conjExamples: (w) =>
    `word ${w.n} (${w.word}): ${w.count} of ${w.total} examples have marks that spell no form of "conj" (shown on the card only, never asked)`,
};
let failed = 0;
if (process.argv.length <= 2) console.log("no set files to check");
for (const file of process.argv.slice(2)) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    console.log(`${file}: cannot be read (${e.message})`);
    failed++;
    continue;
  }
  const res = parseSet(text);
  if (res.set) {
    const groups = res.set.groups.length;
    const forms = res.set.words.filter((w) => w.conj).length;
    console.log(
      `${file}: ok, set ${res.set.id}, ${res.set.words.length} words${forms ? ` (${forms} with forms)` : ""}, ${groups} group${groups > 1 ? "s" : ""}`,
    );
  } else {
    failed++;
    console.log(`${file}: REJECTED`);
    for (const p of res.problems) console.log(`  ${t("setErr." + p.code, p)}`);
  }
  for (const w of res.warnings) console.log(`  warning: ${WARN[w.code] ? WARN[w.code](w) : w.code}`);
}
process.exitCode = failed ? 1 : 0;
