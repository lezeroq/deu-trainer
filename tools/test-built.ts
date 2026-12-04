// The built-in sets as the build writes them, for the unit tests: the app is built once into a temporary folder
// when this module loads, and the folder is removed when the tests exit. Not a test file itself (it does not match
// *.test.ts).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadBuiltinSets } from "./builtin_sets.mjs";

const WEB = fs.mkdtempSync(path.join(os.tmpdir(), "da1-unit-"));
execFileSync("python3", [new URL("build_app.py", import.meta.url).pathname, path.join(WEB, "deu-trainer")], {
  stdio: "ignore",
});
export const BUILT = loadBuiltinSets(WEB);
process.on("exit", () => fs.rmSync(WEB, { recursive: true, force: true }));
