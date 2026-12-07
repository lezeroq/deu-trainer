// The lint guards of src/ (docs/design/ARCHITECTURE.md, "Layers" and "Tooling and CI"): no HTML from strings, no
// regex lookbehind (Safari before 16.4), imports follow the layers, and domain, data, app and i18n use no browser API, timer, clock or randomness of their
// own (no DOM global but a short allow-list); ui touches no storage or network and binds only its own state; rune
// modules (*.svelte.ts) get eslint-plugin-svelte's parser and rules; src/ holds no .js file. Each case lints an
// in-memory snippet at a path under src/ with the repository's eslint.config.js. Type-aware rules are switched off
// here: the snippets are not on disk, so they have no TypeScript program, and the guards do not depend on types
// (`npx eslint .` runs the type-aware rules on the real files).
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { ESLint, type Linter } from "eslint";
import tseslint from "typescript-eslint";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

const eslint = new ESLint({
  cwd: ROOT,
  overrideConfig: [{ ...tseslint.configs.disableTypeChecked, files: ["**/*.ts", "**/*.svelte"] }],
});

async function lint(filePath: string, code: string): Promise<Linter.LintMessage[]> {
  const [result] = await eslint.lintText(code, { filePath: join(ROOT, filePath), warnIgnored: true });
  assert.ok(result, `no result for ${filePath}`);
  return result.messages;
}

function show(messages: Linter.LintMessage[]): string {
  return messages.map((m) => `${m.line}:${m.column} ${m.ruleId ?? "(fatal)"} ${m.message}`).join("\n") || "(none)";
}

/** An error of `ruleId` (whose message contains `text`, if given) in `code` at `filePath`. */
async function assertError(filePath: string, code: string, ruleId: string, text = ""): Promise<void> {
  const messages = await lint(filePath, code);
  assert.ok(
    messages.some((m) => m.ruleId === ruleId && m.severity === 2 && m.message.includes(text)),
    `expected an error of ${ruleId} ${text ? `saying "${text}" ` : ""}in ${filePath}:\n${code}\ngot:\n${show(messages)}`,
  );
}

/** The HTML guard of no-restricted-syntax (the layer guard shares the rule). */
const assertHtmlSyntax = (filePath: string, code: string) =>
  assertError(filePath, code, "no-restricted-syntax", "No HTML from strings");

/** The layer guard. */
const assertLayer = (filePath: string, code: string) => assertError(filePath, code, "no-restricted-syntax", "imports");

/** The purity guard of domain, data, app and i18n (`ruleId` is the core rule that carries it). */
const assertImpure = (filePath: string, code: string, ruleId: string) =>
  assertError(filePath, code, ruleId, "uses no browser API, timer, clock or randomness");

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
    "No HTML from strings",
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
    "No HTML from strings",
  ));

test("setHTMLUnsafe, createContextualFragment and DOMParser's parseFromString are errors", async () => {
  await assertError(
    "src/ui/x.ts",
    "export function f(el: Element, s: string): void {\n  el.setHTMLUnsafe(s);\n}\n",
    "no-restricted-properties",
  );
  await assertError(
    "src/ui/x.ts",
    "export function f(s: string): DocumentFragment {\n  return document.createRange().createContextualFragment(s);\n}\n",
    "no-restricted-properties",
  );
  await assertError(
    "src/platform/x.ts",
    'export function f(s: string): Document {\n  return new DOMParser().parseFromString(s, "text/html");\n}\n',
    "no-restricted-properties",
  );
});

test("window.document.write is an error, in a layer and in main.ts", async () => {
  await assertHtmlSyntax("src/platform/x.ts", "export function f(s: string): void {\n  window.document.write(s);\n}\n");
  await assertHtmlSyntax("src/main.ts", 'window.document.write("<p></p>");\n');
});

test("srcdoc is an error, in markup and as a property", async () => {
  await assertHtmlSyntax(
    "src/ui/X.svelte",
    '<script lang="ts">\n  let { s }: { s: string } = $props();\n</script>\n\n<iframe title="x" srcdoc={s}></iframe>\n',
  );
  await assertHtmlSyntax(
    "src/ui/X.svelte",
    '<script lang="ts">\n  let { srcdoc }: { srcdoc: string } = $props();\n</script>\n\n<iframe title="x" {srcdoc}></iframe>\n',
  );
  await assertError(
    "src/ui/x.ts",
    "export function f(el: HTMLIFrameElement, s: string): void {\n  el.srcdoc = s;\n}\n",
    "no-restricted-properties",
  );
});

test("the HTML guards hold in every layer's own block", async () => {
  for (const dir of ["domain", "data", "app", "i18n", "platform", "ui"])
    await assertHtmlSyntax(
      `src/${dir}/x.ts`,
      "export function f(el: Element, s: string): void {\n  Object.assign(el, { innerHTML: s });\n}\n",
    );
});

// ---- no regex lookbehind (Safari before 16.4 cannot parse it: the module, so the app, would not load) ---------

/** The lookbehind guard of no-restricted-syntax. */
const assertLookbehind = (filePath: string, code: string) =>
  assertError(filePath, code, "no-restricted-syntax", "lookbehind");

test("a regex literal with a lookbehind is an error, in every layer and in a component", async () => {
  await assertLookbehind("src/domain/x.ts", 'export const f = (s: string): string => s.replace(/(?<=a)-/g, "");\n');
  await assertLookbehind("src/app/x.ts", "export const f = (s: string): boolean => /(?<!a)b/u.test(s);\n");
  await assertLookbehind("src/ui/text.ts", 'export const f = (s: string): string => s.replace(/(?<=[a-z])x/g, "");\n');
  await assertLookbehind("src/main.ts", "export const re = /(?<!x)y/;\n");
  await assertLookbehind(
    "src/ui/X.svelte",
    '<script lang="ts">\n  const re = /(?<=a)b/;\n  const ok = re.test("ab");\n</script>\n\n<p>{ok}</p>\n',
  );
});

test("a RegExp built from a string with a lookbehind is an error", async () => {
  await assertLookbehind("src/domain/x.ts", 'export const re = new RegExp("(?<=a)b", "u");\n');
  await assertLookbehind("src/domain/x.ts", 'export const re = RegExp("(?<!a)b");\n');
  await assertLookbehind("src/domain/x.ts", "export const re = new RegExp(`(?<=a)b`);\n");
});

test("a lookahead and a named group are fine", () =>
  assertClean(
    "src/domain/x.ts",
    'export const f = (s: string): string => s.replace(/(?<w>[a-z])-+(?=[a-z])/gu, "$<w>");\n',
  ));

// ---- imports follow the layers -----------------------------------------------------------------------------
// ui → app, i18n, domain; app → data, domain; data → domain; i18n → nothing (domain types only); platform → domain
// (data and app types only); domain → nothing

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
  ["src/data/store.ts", "../i18n/strings.ts"],
  ["src/data/store.ts", "svelte"],
  ["src/app/run.ts", "../platform/clock.ts"],
  ["src/app/run.ts", "../ui/App.svelte"],
  ["src/app/run.ts", "../i18n/strings.ts"],
  ["src/app/run.ts", "svelte/store"],
  ["src/i18n/strings.ts", "../data/store.ts"],
  ["src/i18n/strings.ts", "../app/run.ts"],
  ["src/i18n/strings.ts", "../platform/clock.ts"],
  ["src/i18n/strings.ts", "../ui/App.svelte"],
  ["src/i18n/strings.ts", "../domain/engine.ts"],
  ["src/i18n/strings.ts", "svelte"],
  ["src/platform/clock.ts", "../ui/App.svelte"],
  ["src/ui/x.ts", "../data/store.ts"],
  ["src/ui/x.ts", "../platform/clock.ts"],
  ["src/ui/screens/Home.svelte", "../../data/store.ts"],
  ["src/ui/screens/Home.svelte", "../../platform/clock.ts"],
  // the composition root is no layer's to import
  ["src/domain/engine.ts", "../main.ts"],
  ["src/i18n/strings.ts", "../main.ts"],
  ["src/platform/clock.ts", "../main.ts"],
  ["src/ui/screens/Home.svelte", "../../main.ts"],
  // other spellings of the same path
  ["src/domain/engine.ts", "./../data/store.ts"],
  ["src/domain/engine.ts", "../../src/data/store.ts"],
  ["src/domain/engine.ts", ".././data/store.ts"],
];

for (const [file, from] of forbidden) {
  test(`${file} may not import ${from}`, () => {
    const code = file.endsWith(".svelte")
      ? `<script lang="ts">\n  import { x } from "${from}";\n</script>\n\n<p>{x}</p>\n`
      : `import { x } from "${from}";\n\nexport const y = x;\n`;
    return assertLayer(file, code);
  });
}

test("a type-only import against the layers is an error too", () =>
  assertLayer("src/domain/engine.ts", 'import type { X } from "../data/store.ts";\n\nexport type Y = X;\n'));

test("re-exporting against the layers is an error", async () => {
  await assertLayer("src/domain/engine.ts", 'export { x } from "../data/store.ts";\n');
  await assertLayer("src/domain/engine.ts", 'export * from "../data/store.ts";\n');
});

test("a dynamic import against the layers is an error", () =>
  assertLayer("src/domain/engine.ts", 'export const m = import("../data/store.ts");\n'));

test("import(...) in a type against the layers is an error", () =>
  assertLayer("src/domain/engine.ts", 'export type S = import("../data/store.ts").Store;\n'));

test("i18n may import only types from the domain", async () => {
  await assertClean(
    "src/i18n/strings.ts",
    'import type { Learn } from "../domain/types.ts";\n\nexport type L = Learn;\nexport type T = import("../domain/types.ts").Learn;\n',
  );
  await assertLayer("src/i18n/strings.ts", 'export const m = import("../domain/engine.ts");\n');
  await assertLayer("src/i18n/strings.ts", 'export { levelOf } from "../domain/engine.ts";\n');
});

test("platform may import only types from data and app", async () => {
  const message = "imports only types from data and app";
  await assertError(
    "src/platform/x.ts",
    'import { createStore } from "../data/store.ts";\n\nexport const c = createStore;\n',
    "no-restricted-syntax",
    message,
  );
  await assertError(
    "src/platform/x.ts",
    'import { createApp } from "../app/app.ts";\n\nexport const c = createApp;\n',
    "no-restricted-syntax",
    message,
  );
  await assertClean(
    "src/platform/x.ts",
    'import type { KeyValue } from "../data/ports.ts";\n\nexport type K = KeyValue;\n',
  );
  await assertClean("src/platform/x.ts", 'import type { Clock } from "../app/ports.ts";\n\nexport type C = Clock;\n');
});

test("data may import the domain's types", () =>
  assertClean(
    "src/data/store.ts",
    'import type { Learn } from "../domain/types.ts";\n\nexport type Stored = Learn;\n',
  ));

test("each layer may import what lies to its right", async () => {
  await assertClean("src/domain/engine.ts", 'import { f } from "./fsrs.ts";\n\nexport const g = f;\n');
  await assertClean("src/data/store.ts", 'import { e } from "../domain/engine.ts";\n\nexport const u = e;\n');
  await assertClean(
    "src/app/run.ts",
    'import { e } from "../domain/engine.ts";\nimport { s } from "../data/store.ts";\n\nexport const all = [e, s];\n',
  );
  await assertClean(
    "src/platform/clock.ts",
    'import type { Learn } from "../domain/types.ts";\n\nexport type L = Learn;\n',
  );
  await assertClean(
    "src/ui/screens/Home.svelte",
    '<script lang="ts">\n  import { run } from "../../app/run.ts";\n  import { levelOf } from "../../domain/engine.ts";\n  import { t } from "../../i18n/strings.ts";\n  import Button from "../parts/Button.svelte";\n  import { writable } from "svelte/store";\n\n  const w = writable(0);\n</script>\n\n<Button label={t(run)} />\n<p>{$w} {levelOf(1)}</p>\n',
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

// ---- rune modules (*.svelte.ts) ----------------------------------------------------------------------------

test("a rune module with $state and $derived has no message", () =>
  assertClean(
    "src/ui/x.svelte.ts",
    [
      "export function counter() {",
      "  let count = $state(0);",
      "  let doubled = $derived(count * 2);",
      "  return {",
      "    get count(): number {",
      "      return count;",
      "    },",
      "    get doubled(): number {",
      "      return doubled;",
      "    },",
      "    add(): void {",
      "      count += 1;",
      "    },",
      "  };",
      "}",
      "",
    ].join("\n"),
  ));

test("eslint-plugin-svelte's rules hold in a rune module", async () => {
  const messages = await lint("src/ui/x.svelte.ts", "export function f(s: string): void {\n  $inspect(s);\n}\n");
  assert.ok(
    messages.some((m) => m.ruleId === "svelte/no-inspect"),
    `expected svelte/no-inspect:\n${show(messages)}`,
  );
});

test("the HTML guards hold in a rune module", async () => {
  await assertError(
    "src/ui/x.svelte.ts",
    "export function f(el: Element, s: string): void {\n  let n = $state(0);\n  n += 1;\n  el.innerHTML = s + String(n);\n}\n",
    "no-restricted-properties",
    "No HTML from strings",
  );
  await assertHtmlSyntax(
    "src/ui/x.svelte.ts",
    "export function f(el: Element, s: string): void {\n  Object.assign(el, { innerHTML: s });\n}\n",
  );
});

// ---- domain, data, app and i18n: no browser API, timer, clock or randomness ----------------------------------

const PURE = ["domain", "data", "app", "i18n"];
const BROWSER_GLOBALS = [
  "window",
  "self",
  "document",
  "navigator",
  "location",
  "history",
  "localStorage",
  "sessionStorage",
  "indexedDB",
  "caches",
  "fetch",
  "XMLHttpRequest",
  "setTimeout",
  "setInterval",
  "clearTimeout",
  "clearInterval",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "performance",
  "speechSynthesis",
  "alert",
  "confirm",
  "prompt",
];

for (const name of BROWSER_GLOBALS)
  test(`${name} is an error in domain, data, app and i18n`, async () => {
    for (const dir of PURE)
      await assertImpure(`src/${dir}/x.ts`, `export const f = (): unknown => ${name};\n`, "no-restricted-globals");
    await assertImpure(
      "src/app/x.ts",
      `export const g = (): unknown => globalThis.${name};\n`,
      "no-restricted-properties",
    );
  });

test("a call of a browser global is an error there, also through globalThis", async () => {
  await assertImpure("src/data/x.ts", 'export const r = fetch("sets/index.json");\n', "no-restricted-globals");
  await assertImpure(
    "src/data/x.ts",
    'export const v = localStorage.getItem("da1:v2:learn");\n',
    "no-restricted-globals",
  );
  await assertImpure("src/app/x.ts", "export const t = setTimeout(() => undefined, 10);\n", "no-restricted-globals");
  await assertImpure("src/app/x.ts", 'export const r = globalThis.fetch("x");\n', "no-restricted-properties");
  await assertImpure("src/app/x.ts", 'export const r = globalThis["setTimeout"];\n', "no-restricted-properties");
});

test("the clock and randomness are errors in domain, data, app and i18n", async () => {
  for (const dir of PURE) {
    const file = `src/${dir}/x.ts`;
    await assertImpure(file, "export const now = (): number => Date.now();\n", "no-restricted-properties");
    await assertImpure(file, "export const r = (): number => Math.random();\n", "no-restricted-properties");
    await assertImpure(
      file,
      "export const b = (): Uint8Array => crypto.getRandomValues(new Uint8Array(4));\n",
      "no-restricted-globals",
    );
    await assertImpure(file, "export const id = (): string => crypto.randomUUID();\n", "no-restricted-globals");
    await assertImpure(file, "export const today = (): Date => new Date();\n", "no-restricted-syntax");
    await assertImpure(file, "export const today = (): string => Date();\n", "no-restricted-syntax");
  }
});

test("given days and dates, Date.UTC, Intl and an rng passed in are fine there", async () => {
  for (const dir of PURE)
    await assertClean(
      `src/${dir}/x.ts`,
      [
        "export function shift(day: string, n: number): string {",
        '  const [y = 0, m = 1, d = 1] = day.split("-").map(Number);',
        "  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);",
        "}",
        "export const weekday = (y: number, m: number, d: number): number =>",
        "  (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;",
        "export const at = (ms: number): Date => new Date(ms);",
        "export const parsed = (s: string): number => Date.parse(s);",
        "export const shown = (y: number, m: number, d: number): string =>",
        '  new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long" }).format(new Date(y, m - 1, d));',
        'export const plural = (n: number): string => new Intl.PluralRules("ru-RU").select(n);',
        "export const pick = <T>(items: T[], rng: () => number): T | undefined => items[Math.floor(rng() * items.length)];",
        "",
      ].join("\n"),
    );
});

test("Intl.DateTimeFormat's format() and formatToParts() without a date are errors in domain, data, app and i18n", async () => {
  for (const dir of PURE) {
    const file = `src/${dir}/x.ts`;
    await assertImpure(
      file,
      'export const s = (): string => new Intl.DateTimeFormat("ru-RU").format();\n',
      "no-restricted-syntax",
    );
    await assertImpure(
      file,
      'export const p = (): unknown => new Intl.DateTimeFormat("ru-RU").formatToParts();\n',
      "no-restricted-syntax",
    );
    await assertImpure(
      file,
      'const f = new Intl.DateTimeFormat("ru-RU");\nexport const s = (): string => f.format();\n',
      "no-restricted-syntax",
    );
    await assertImpure(
      file,
      'const f = new Intl.DateTimeFormat("ru-RU");\nexport const s = (): string => f["format"]();\n',
      "no-restricted-syntax",
    );
  }
});

test("formatting a given date or number stays allowed there", async () => {
  for (const dir of PURE)
    await assertClean(
      `src/${dir}/x.ts`,
      'export const p = (): unknown => new Intl.DateTimeFormat("ru-RU").formatToParts(new Date(0));\n' +
        'export const n = (): string => new Intl.NumberFormat("ru-RU").format(1);\n',
    );
});

test("platform and ui may format the current time", async () => {
  for (const path of ["src/platform/x.ts", "src/ui/x.ts"])
    await assertClean(path, 'export const s = (): string => new Intl.DateTimeFormat("ru-RU").format();\n');
});

test("DOM globals are errors in domain, data, app and i18n", async () => {
  await assertImpure(
    "src/domain/x.ts",
    'export const f = (g: () => void): void => addEventListener("x", g);\n',
    "no-restricted-globals",
  );
  await assertImpure(
    "src/domain/x.ts",
    'export const f = (): boolean => matchMedia("(x)").matches;\n',
    "no-restricted-globals",
  );
  await assertImpure("src/domain/x.ts", "export const f = (): void => scrollTo(0, 0);\n", "no-restricted-globals");
  await assertImpure(
    "src/app/x.ts",
    'export const f = (): unknown => new SpeechSynthesisUtterance("x");\n',
    "no-restricted-globals",
  );
  await assertImpure(
    "src/app/x.ts",
    "export const f = (g: () => void): void => queueMicrotask(g);\n",
    "no-restricted-globals",
  );
  await assertImpure("src/data/x.ts", "export const f = (): unknown => new Image();\n", "no-restricted-globals");
  await assertImpure(
    "src/i18n/x.ts",
    "export const f = (e: Element): unknown => getComputedStyle(e);\n",
    "no-restricted-globals",
  );
  await assertImpure(
    "src/app/x.ts",
    'export const f = (): unknown => globalThis.matchMedia("x");\n',
    "no-restricted-properties",
  );
});

test("the allowed globals stay allowed in the domain", () =>
  assertClean(
    "src/domain/x.ts",
    [
      "export const f = (s: string, x: object): unknown => [",
      "  new URL(s), new URLSearchParams(s), new TextEncoder().encode(s), new TextDecoder().decode(new Uint8Array()),",
      '  structuredClone(x), Date.UTC(2026, 0, 1), new Date(0), new Intl.Collator("de").compare(s, s),',
      "  JSON.stringify([...new Map<string, number>()]), Math.floor(1.5),",
      "];",
      "export const g = (s: string): void => console.warn(s);",
      "",
    ].join("\n"),
  ));

test("platform and ui may use DOM globals", async () => {
  for (const path of ["src/platform/x.ts", "src/ui/x.ts"])
    await assertClean(
      path,
      'export const f = (g: () => void): boolean => (addEventListener("x", g), matchMedia("(x)").matches);\n',
    );
});

// ---- ui keeps no state of its own and binds only its own state ---------------------------------------------

test("ui keeps no storage and fetches nothing", async () => {
  const message = "src/ui/ reads and writes through the app";
  for (const code of ['localStorage.getItem("x")', 'fetch("x")', 'indexedDB.open("x")', "caches.keys()"])
    await assertError("src/ui/x.ts", `export const f = (): unknown => ${code};\n`, "no-restricted-globals", message);
  await assertClean("src/ui/x.ts", 'export function f(): void {\n  document.title = "x";\n}\n');
});

test("ui keeps no storage and fetches nothing through window, self or globalThis either", async () => {
  const message = "src/ui/ reads and writes through the app";
  for (const code of [
    'window.localStorage.getItem("x")',
    'window.sessionStorage.getItem("x")',
    'window.fetch("x")',
    "self.caches.keys()",
    'globalThis.indexedDB.open("x")',
    "new window.XMLHttpRequest()",
    'window["fetch"]("x")',
  ])
    await assertError("src/ui/x.ts", `export const f = (): unknown => ${code};\n`, "no-restricted-properties", message);
  await assertError(
    "src/ui/x.ts",
    'export function f(): unknown {\n  const { fetch: get } = window;\n  return get("x");\n}\n',
    "no-restricted-properties",
    message,
  );
  await assertError(
    "src/ui/X.svelte",
    '<script lang="ts">\n  export const f = (): unknown => window.localStorage.getItem("x");\n</script>\n',
    "no-restricted-properties",
    message,
  );
  // the HTML guards of the rule still hold in ui
  await assertError(
    "src/ui/x.ts",
    "export function f(el: Element, s: string): void {\n  el.innerHTML = s;\n}\n",
    "no-restricted-properties",
    "No HTML from strings",
  );
  await assertClean("src/ui/x.ts", "export function f(): void {\n  window.scrollTo(0, 0);\n}\n");
});

test("a binding reaches only local state", async () => {
  await assertError(
    "src/ui/X.svelte",
    '<script lang="ts">\n  import type { RunView } from "../app/run.ts";\n\n  let { view }: { view: RunView } = $props();\n</script>\n\n<input bind:value={view.ex.typed} />\n',
    "no-restricted-syntax",
    "A binding to a property (bind:value={a.b}, bind:this={a[i]}) is refused",
  );
  await assertError(
    "src/ui/X.svelte",
    '<script lang="ts">\n  const refs: HTMLElement[] = [];\n</script>\n\n<p bind:this={refs[0]}></p>\n',
    "no-restricted-syntax",
    "A binding to a property",
  );
  await assertClean(
    "src/ui/X.svelte",
    '<script lang="ts">\n  let text = $state("");\n</script>\n\n<input bind:value={text} />\n',
  );
});

test("a .js file under src/ is an error", async () => {
  for (const path of ["src/domain/x.js", "src/ui/x.svelte.js", "src/x.mjs", "src/app/x.cjs"])
    await assertError(path, "export const a = 1;\n", "no-restricted-syntax", "src/ is TypeScript");
});

test("a local name that shadows a browser global is fine there", () =>
  assertClean(
    "src/domain/x.ts",
    "export const last = (history: number[], location: string): string => `${location}: ${String(history.at(-1))}`;\n",
  ));

test("the HTML and layer guards still hold in domain, data, app and i18n", async () => {
  for (const dir of PURE) {
    const file = `src/${dir}/x.ts`;
    await assertError(
      file,
      "export function f(el: Element, s: string): void {\n  el.innerHTML = s;\n}\n",
      "no-restricted-properties",
      "No HTML from strings",
    );
    await assertHtmlSyntax(
      file,
      "export function f(el: Element, s: string): void {\n  Object.assign(el, { innerHTML: s });\n}\n",
    );
    await assertLayer(file, 'import { x } from "../ui/App.svelte";\n\nexport const y = x;\n');
  }
});

test("platform, ui and main.ts may use the browser, the clock and randomness", async () => {
  await assertClean(
    "src/platform/clock.ts",
    [
      "export const now = (): number => Date.now() + performance.now() * 0;",
      "export const today = (): Date => new Date();",
      "export const rng = (): number => Math.random();",
      "export const read = (key: string): string | null => localStorage.getItem(key);",
      "export const later = (f: () => void): number => setTimeout(f, 10);",
      "export const get = (url: string): Promise<Response> => fetch(url);",
      "",
    ].join("\n"),
  );
  await assertClean(
    "src/ui/x.ts",
    'export function f(): void {\n  requestAnimationFrame(() => window.scrollTo(0, 0));\n  document.title = "x";\n}\n',
  );
  await assertClean("src/main.ts", 'document.getElementById("app")?.focus();\n');
});
