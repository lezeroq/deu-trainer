// The lint guards of src/ (docs/design/ARCHITECTURE.md, "Layers" and "Tooling and CI"): no HTML from strings, and
// imports follow the layers. Each case lints an in-memory snippet at a path under src/ with the repository's
// eslint.config.js. Type-aware rules are switched off here: the snippets are not on disk, so they have no
// TypeScript program, and the guards do not depend on types (`npx eslint .` runs the type-aware rules on the real
// files).
import assert from "node:assert/strict";
import { test } from "node:test";

import { ESLint, type Linter } from "eslint";
import tseslint from "typescript-eslint";

const ROOT = new URL("..", import.meta.url).pathname;

const eslint = new ESLint({
  cwd: ROOT,
  overrideConfig: [{ ...tseslint.configs.disableTypeChecked, files: ["**/*.ts", "**/*.svelte"] }],
});

async function lint(filePath: string, code: string): Promise<Linter.LintMessage[]> {
  const [result] = await eslint.lintText(code, { filePath: ROOT + filePath, warnIgnored: true });
  assert.ok(result, `no result for ${filePath}`);
  return result.messages;
}

function show(messages: Linter.LintMessage[]): string {
  return messages.map((m) => `${m.line}:${m.column} ${m.ruleId ?? "(fatal)"} ${m.message}`).join("\n") || "(none)";
}

async function assertError(filePath: string, code: string, ruleId: string): Promise<void> {
  const messages = await lint(filePath, code);
  assert.ok(
    messages.some((m) => m.ruleId === ruleId && m.severity === 2),
    `expected an error of ${ruleId} in ${filePath}:\n${code}\ngot:\n${show(messages)}`,
  );
}

async function assertClean(filePath: string, code: string): Promise<void> {
  const messages = await lint(filePath, code);
  assert.deepEqual(messages, [], `expected no message in ${filePath}:\n${code}\ngot:\n${show(messages)}`);
}

// ---- no HTML from strings ----------------------------------------------------------------------------------

test("writing innerHTML is an error", () =>
  assertError(
    "src/ui/x.ts",
    "export function f(el: Element, s: string): void {\n  el.innerHTML = s;\n}\n",
    "no-restricted-properties",
  ));

test("reading outerHTML is an error", () =>
  assertError(
    "src/ui/x.ts",
    "export function f(el: Element): string {\n  return el.outerHTML;\n}\n",
    "no-restricted-properties",
  ));

test("insertAdjacentHTML is an error", () =>
  assertError(
    "src/ui/x.ts",
    'export function f(el: Element, s: string): void {\n  el.insertAdjacentHTML("beforeend", s);\n}\n',
    "no-restricted-properties",
  ));

test("document.write is an error", () =>
  assertError(
    "src/platform/x.ts",
    "export function f(s: string): void {\n  document.write(s);\n}\n",
    "no-restricted-properties",
  ));

test("innerHTML through a computed key or an object key is an error", async () => {
  await assertError(
    "src/ui/x.ts",
    'export function f(el: Element, s: string): void {\n  el["innerHTML"] = s;\n}\n',
    "no-restricted-properties",
  );
  await assertError(
    "src/ui/x.ts",
    "export function f(el: Element, s: string): void {\n  Object.assign(el, { innerHTML: s });\n}\n",
    "no-restricted-syntax",
  );
});

test("innerHTML in a component's script is an error", () =>
  assertError(
    "src/ui/X.svelte",
    '<script lang="ts">\n  export function f(el: Element, s: string): void {\n    el.innerHTML = s;\n  }\n</script>\n',
    "no-restricted-properties",
  ));

test("{@html} is an error", () =>
  assertError(
    "src/ui/X.svelte",
    '<script lang="ts">\n  interface Props {\n    s: string;\n  }\n  let { s }: Props = $props();\n</script>\n\n<p>{@html s}</p>\n',
    "svelte/no-at-html-tags",
  ));

test("bind:innerHTML is an error", () =>
  assertError(
    "src/ui/X.svelte",
    '<script lang="ts">\n  let s = $state("");\n</script>\n\n<div contenteditable="true" bind:innerHTML={s}></div>\n',
    "no-restricted-syntax",
  ));

// ---- imports follow the layers -----------------------------------------------------------------------------

const forbidden: [file: string, from: string][] = [
  ["src/domain/engine.ts", "../data/store.ts"],
  ["src/domain/engine.ts", "../app/run.ts"],
  ["src/domain/engine.ts", "../platform/clock.ts"],
  ["src/domain/engine.ts", "../ui/App.svelte"],
  ["src/domain/engine.ts", "../i18n/strings.ts"],
  ["src/domain/engine.ts", "svelte"],
  ["src/domain/engine.ts", "svelte/store"],
  ["src/domain/sub/deep.ts", "../../data/store.ts"],
  ["src/data/store.ts", "../app/run.ts"],
  ["src/data/store.ts", "../platform/storage.ts"],
  ["src/data/store.ts", "../ui/App.svelte"],
  ["src/data/store.ts", "svelte"],
  ["src/app/run.ts", "../platform/clock.ts"],
  ["src/app/run.ts", "../ui/App.svelte"],
  ["src/app/run.ts", "svelte/store"],
  ["src/platform/clock.ts", "../ui/App.svelte"],
  ["src/ui/x.ts", "../data/store.ts"],
  ["src/ui/x.ts", "../platform/clock.ts"],
  ["src/ui/screens/Home.svelte", "../../data/store.ts"],
  ["src/ui/screens/Home.svelte", "../../platform/clock.ts"],
];

for (const [file, from] of forbidden) {
  test(`${file} may not import ${from}`, () => {
    const code = file.endsWith(".svelte")
      ? `<script lang="ts">\n  import { x } from "${from}";\n</script>\n\n<p>{x}</p>\n`
      : `import { x } from "${from}";\n\nexport const y = x;\n`;
    return assertError(file, code, "no-restricted-imports");
  });
}

test("a type-only import against the layers is an error too", () =>
  assertError(
    "src/domain/engine.ts",
    'import type { X } from "../data/store.ts";\n\nexport type Y = X;\n',
    "no-restricted-imports",
  ));

test("re-exporting against the layers is an error", () =>
  assertError("src/domain/engine.ts", 'export { x } from "../data/store.ts";\n', "no-restricted-imports"));

test("data may import the domain's types", () =>
  assertClean(
    "src/data/store.ts",
    'import type { Learn } from "../domain/types.ts";\n\nexport type Stored = Learn;\n',
  ));

test("each layer may import what lies to its right", async () => {
  await assertClean("src/domain/engine.ts", 'import { f } from "./fsrs.ts";\n\nexport const g = f;\n');
  await assertClean("src/data/store.ts", 'import { t } from "../i18n/strings.ts";\n\nexport const u = t;\n');
  await assertClean(
    "src/app/run.ts",
    'import { e } from "../domain/engine.ts";\nimport { s } from "../data/store.ts";\nimport { t } from "../i18n/strings.ts";\n\nexport const all = [e, s, t];\n',
  );
  await assertClean(
    "src/platform/clock.ts",
    'import type { Learn } from "../domain/types.ts";\n\nexport type L = Learn;\n',
  );
  await assertClean(
    "src/ui/screens/Home.svelte",
    '<script lang="ts">\n  import { run } from "../../app/run.ts";\n  import { t } from "../../i18n/strings.ts";\n  import Button from "../parts/Button.svelte";\n  import { writable } from "svelte/store";\n\n  const w = writable(0);\n</script>\n\n<Button label={t(run)} />\n<p>{$w}</p>\n',
  );
});

test("main.ts, the composition root, may import every layer", () =>
  assertClean(
    "src/main.ts",
    [
      'import { mount } from "svelte";',
      'import { e } from "./domain/engine.ts";',
      'import { s } from "./data/store.ts";',
      'import { r } from "./app/run.ts";',
      'import { c } from "./platform/clock.ts";',
      'import { t } from "./i18n/strings.ts";',
      'import App from "./ui/App.svelte";',
      "",
      "export const all = [mount, e, s, r, c, t, App];",
      "",
    ].join("\n"),
  ));

// ---- a clean component -------------------------------------------------------------------------------------

test("a clean component with $props() and an interface Props has no message", () =>
  assertClean(
    "src/ui/parts/Badge.svelte",
    [
      '<script lang="ts">',
      "  interface Props {",
      "    level: number;",
      "    label?: string;",
      "  }",
      "",
      '  let { level, label = "" }: Props = $props();',
      "  let shown = $derived(label || String(level));",
      "</script>",
      "",
      '<span class="badge">{shown}</span>',
      "",
    ].join("\n"),
  ));
