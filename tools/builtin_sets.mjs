// Reads the built-in word sets of a build (<web>/deu-trainer/data/sets/) through the app's own check, for the
// tools that need them outside the browser (tools/test-built.ts for the unit tests, tools/e2e.mjs,
// tools/simulate.mjs).
import fs from "node:fs";
import path from "node:path";
import { checkSet } from "../src/domain/sets.ts";

export function loadBuiltinSets(web = "dist") {
  const dir = path.resolve(web, "deu-trainer", "data", "sets");
  const index = JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8"));
  const sets = index.map((entry) => {
    const res = checkSet(JSON.parse(fs.readFileSync(path.join(dir, entry.file), "utf8")));
    if (!res.set) throw new Error(`built-in set ${entry.id} does not pass the check: ${JSON.stringify(res.problems)}`);
    return res.set;
  });
  return { index, sets, builtinSets: index.map((e) => e.id) };
}
