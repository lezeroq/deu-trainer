// Reads the built-in word sets of a build (<web>/deutsch-a1/data/sets/) through the app's own check, for the
// tools that need them outside the browser (tools/convert_backup.mjs, tools/unit.test.mjs, tools/e2e.mjs).
import fs from "node:fs";
import path from "node:path";
import { checkSet } from "../app/js/sets.js";

export function loadBuiltinSets(web = "dist") {
  const dir = path.resolve(web, "deutsch-a1", "data", "sets");
  const index = JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8"));
  const sets = index.map((entry) => {
    const res = checkSet(JSON.parse(fs.readFileSync(path.join(dir, entry.file), "utf8")));
    if (!res.set) throw new Error(`built-in set ${entry.id} does not pass the check: ${JSON.stringify(res.problems)}`);
    return res.set;
  });
  // bare word id -> the first built-in set that has it, as the app's migration looks it up
  const lookup = new Map();
  for (const set of sets) for (const w of set.words) if (!lookup.has(w.id)) lookup.set(w.id, set.id);
  return { index, sets, lookup, builtinSets: index.map((e) => e.id) };
}
