// Every Node script of tools/ runs through the .ts hook (tools/ts-register.mjs), so that it may import
// src/**/*.ts on any Node 22: Ubuntu's node strips no types (docs/design/IMPLEMENTATION.md). The Makefile runs
// them all with its NODE, and the Python tools that run a script of tools/ pass the hook too (test_build_app.py
// runs build_app.py's set check through it). These tests hold the Makefile to that, and run NODE as `make` expands
// it, from another folder, on a script that imports TypeScript.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const HOOKED = `node --import ${join(ROOT, "tools", "ts-register.mjs")} `;

/** The commands `make -n <target>` would run (nothing runs). */
function dryRun(target: string): string[] {
  const env = { ...process.env };
  // `make test` runs this file: the outer make's flags (a jobserver, -s, ...) are not for this one
  for (const name of ["MAKEFLAGS", "MFLAGS", "MAKELEVEL"]) delete env[name];
  const out = execFileSync("make", ["-n", "--no-print-directory", "-C", ROOT, target], { encoding: "utf8", env });
  return out.split("\n").filter((line) => line.trim() !== "");
}

const NODE_TARGETS: [target: string, script: string][] = [
  ["test", "--test --test-reporter=spec tools/unit.test.mjs"],
  ["test", "--test --test-reporter=spec 'tools/**/*.test.ts'"],
  ["simulate", "tools/simulate.mjs"],
  ["check-sets", "tools/check_sets.mjs"],
  ["e2e-run", "tools/e2e.mjs"],
  ["icons", "tools/render_icons.mjs"],
];

for (const target of new Set(NODE_TARGETS.map(([t]) => t))) {
  test(`make ${target} runs node only through the hook`, () => {
    const commands = dryRun(target);
    const node = commands.filter((c) => /(^|[\s;&|(])node\s/.test(c));
    assert.ok(node.length > 0, `make -n ${target} runs no node:\n${commands.join("\n")}`);
    for (const command of node) assert.ok(command.startsWith(HOOKED), `not through the hook: ${command}`);
    for (const [t, script] of NODE_TARGETS)
      if (t === target)
        assert.ok(
          node.some((c) => c.startsWith(HOOKED + script)),
          `make ${target} does not run ${script}:\n${node.join("\n")}`,
        );
  });
}

test("no recipe of the Makefile runs node but through NODE", () => {
  const recipes = readFileSync(join(ROOT, "Makefile"), "utf8")
    .split("\n")
    .filter((line) => line.startsWith("\t"));
  assert.deepEqual(
    recipes.filter((line) => /(^|[\s;&|(])node\s/.test(line)),
    [],
  );
});

test("the Python tools run the scripts of tools/ through the hook", () => {
  const callers = readdirSync(join(ROOT, "tools"))
    .filter((name) => name.endsWith(".py") && !name.startsWith("test_"))
    .map((name) => [name, readFileSync(join(ROOT, "tools", name), "utf8")] as const)
    .filter(([, source]) => /"[^"\n]*\.mjs"/.test(source));
  assert.ok(callers.some(([name]) => name === "build_app.py"));
  for (const [name, source] of callers) assert.match(source, /"--import"/, `${name} runs a script without the hook`);
  for (const [name, source] of callers) assert.match(source, /ts-register\.mjs/, `${name} names no hook`);
});

test("NODE, as make expands it, runs a script that imports TypeScript, from any folder", () => {
  const [command] = dryRun("check-sets").filter((c) => c.startsWith(HOOKED));
  assert.ok(command);
  const node = HOOKED.trim().split(" ");
  assert.equal(node.length, 3, `a path with a space: ${HOOKED}`);
  const dir = mkdtempSync(join(tmpdir(), "da1-hook-"));
  try {
    mkdirSync(join(dir, "src", "domain"), { recursive: true });
    mkdirSync(join(dir, "tools"));
    // an enum: Node's own type stripping refuses it (and Ubuntu's node strips nothing), so only the hook runs it
    writeFileSync(
      join(dir, "src", "domain", "level.ts"),
      'enum Level {\n  Card,\n  Choice,\n}\nexport const name = (n: number): string => Level[n] ?? "?";\n',
    );
    writeFileSync(
      join(dir, "src", "domain", "engine.ts"),
      'import { name } from "./level.ts";\n\nexport const shown: string = name(1);\n',
    );
    writeFileSync(
      join(dir, "tools", "probe.mjs"),
      'import { shown } from "../src/domain/engine.ts";\n\nconsole.log(`hook ok: ${shown}`);\n',
    );
    const [bin, ...args] = node as [string, ...string[]];
    const out = execFileSync(bin, [...args, "tools/probe.mjs"], { cwd: dir, encoding: "utf8" });
    assert.equal(out, "hook ok: Choice\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
