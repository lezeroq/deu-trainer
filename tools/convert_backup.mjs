// One-off converter: a progress backup of format 1 (written before word sets had ids; word ids bare, "w0001")
// to format 2, which the app imports: every progress key and `last` become "<built-in set>:<word id>"; the
// word states, tick, days and settings stay exactly as they are. The set of a word is looked up in the
// built-in set files of a build.
//
// Usage: node tools/convert_backup.mjs <in.json> <out.json> [--web dist]
//   --web  the build whose data/sets/ decide the set of each word (default dist, i.e. after `make`)
// A word id no built-in set has stops the conversion (nothing is written).
import fs from "node:fs";
import { checkBackup } from "../app/js/store.js";
import { loadBuiltinSets } from "./builtin_sets.mjs";

const argv = process.argv.slice(2);
const webAt = argv.indexOf("--web");
const web = webAt >= 0 ? argv.splice(webAt, 2)[1] : "dist";
const [input, output] = argv;
if (!input || !output) {
  console.log("usage: node tools/convert_backup.mjs <in.json> <out.json> [--web dist]");
  process.exit(2);
}
const fail = (msg) => {
  console.log(msg);
  process.exit(1);
};

const { lookup, builtinSets } = loadBuiltinSets(web);
const obj = JSON.parse(fs.readFileSync(input, "utf8"));
if (obj?.app !== "deutsch-a1" || obj.format !== 1) fail(`${input} is not a format 1 backup of deutsch-a1`);
const key = (id) => {
  const set = lookup.get(id);
  if (!set) fail(`word ${id} is in no built-in set, nothing written`);
  return `${set}:${id}`;
};
const progress = {};
for (const [id, state] of Object.entries(obj.learn.progress)) progress[key(id)] = state;
const learn = { tick: obj.learn.tick, last: obj.learn.last === null ? null : key(obj.learn.last), progress };
const out = {
  app: obj.app,
  format: 2,
  exported: obj.exported,
  settings: obj.settings,
  learn,
  days: obj.days,
  sets: [],
};

const problems = checkBackup(out, builtinSets);
if (problems.length) fail(`the converted backup does not pass the app's check:\n  ${problems.join("\n  ")}`);
fs.writeFileSync(output, JSON.stringify(out, null, 2) + "\n");
const perSet = {};
for (const k of Object.keys(progress)) perSet[k.split(":")[0]] = (perSet[k.split(":")[0]] || 0) + 1;
const sets = Object.entries(perSet).map(([s, n]) => `${s} ${n}`);
console.log(`${output}: format 2, ${Object.keys(progress).length} words (${sets.join(", ")}), last ${learn.last}`);
