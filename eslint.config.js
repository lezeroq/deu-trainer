import js from "@eslint/js";
import svelte from "eslint-plugin-svelte";
import globals from "globals";
import tseslint from "typescript-eslint";

import svelteConfig from "./svelte.config.js";

// the new interface (src/, tsconfig.json) and the TypeScript of the tools (tsconfig.tools.json)
const SRC_TS = ["src/**/*.ts"];
const TOOLS_TS = ["tools/**/*.ts", "vite.config.ts"];
const SVELTE = ["src/**/*.svelte"];
const SRC = ["src/**/*.ts", "src/**/*.svelte"];

/** The given configs, each limited to `files`. */
const only = (files, configs) => configs.map((config) => ({ ...config, files }));

// ---- no HTML from strings (docs/design/ARCHITECTURE.md, "Tooling and CI") ------------------------------------
const NO_HTML = "No HTML from strings: build elements, or let Svelte do it (docs/design/ARCHITECTURE.md)";
const HTML_PROPERTIES = [
  "innerHTML",
  "outerHTML",
  "insertAdjacentHTML",
  "setHTMLUnsafe",
  "parseHTMLUnsafe",
  "createContextualFragment",
  "parseFromString",
  "srcdoc",
].map((property) => ({ property, message: NO_HTML }));
// no-restricted-syntax takes one list per file, and the layer blocks below add theirs: each repeats these
const HTML_SYNTAX = [
  // Object.assign(el, { innerHTML }), const { outerHTML } = el, and the like
  "Property:matches([key.name=/^(innerHTML|outerHTML|srcdoc)$/], [key.value=/^(innerHTML|outerHTML|srcdoc)$/])",
  // window.document.write(s) (no-restricted-properties only knows document.write)
  "MemberExpression[object.property.name='document'][property.name=/^write(ln)?$/]",
  // <div contenteditable bind:innerHTML={s}>, <iframe srcdoc={s}>, <iframe {srcdoc}>
  "SvelteDirective[kind='Binding'][key.name.name=/^(innerHTML|outerHTML)$/]",
  "SvelteAttribute[key.name='srcdoc'], SvelteShorthandAttribute[key.name='srcdoc']",
].map((selector) => ({ selector, message: NO_HTML }));

// ---- imports follow the layers (docs/design/ARCHITECTURE.md, "Layers") ---------------------------------------
/** A relative path that climbs out of the importing layer into one of `layers` (or to src/main.ts, if `main`). */
function into(layers, main) {
  const target = `(${layers.join("|")})(/|$)` + (main ? "|main(\\.ts)?$" : "");
  return new RegExp(`^(\\.\\.?/)*\\.\\./(\\./)*(src/)?(${target})`);
}

/** Every import of a module whose name matches `re`: static, dynamic, re-export and `import("…").T` in a type. */
function importsOf(re, valuesOnly = false) {
  const name = `/${re.source}/`;
  if (valuesOnly)
    return [
      `ImportDeclaration[importKind='value'][source.value=${name}]`,
      `:matches(ExportNamedDeclaration, ExportAllDeclaration)[exportKind='value'][source.value=${name}]`,
      `ImportExpression[source.value=${name}]`,
    ].join(", ");
  return [
    `:matches(ImportDeclaration, ExportNamedDeclaration, ExportAllDeclaration, ImportExpression)[source.value=${name}]`,
    `TSImportType[argument.literal.value=${name}]`,
  ].join(", ");
}

/**
 * `src/<name>/` imports nothing from the `others` layers nor from src/main.ts, the composition root; with `svelte`
 * nothing from svelte either; with `domainTypes` only types from the domain.
 */
function layer(name, others, { svelte = false, domainTypes = false } = {}) {
  const what = [...others, ...(svelte ? ["svelte"] : []), "main.ts"].join(", ");
  const message = `src/${name}/ imports nothing from ${what} (docs/design/ARCHITECTURE.md, Layers)`;
  const rules = [{ selector: importsOf(into(others, true)), message }];
  if (svelte) rules.push({ selector: importsOf(/^svelte(\/|$)/), message });
  if (domainTypes)
    rules.push({
      selector: importsOf(into(["domain"], false), true),
      message: `src/${name}/ imports only types from domain (docs/design/ARCHITECTURE.md, Layers)`,
    });
  return {
    files: [`src/${name}/**/*.ts`, `src/${name}/**/*.svelte`],
    rules: { "no-restricted-syntax": ["error", ...HTML_SYNTAX, ...rules] },
  };
}

export default [
  { ignores: ["build/", "dist/", "node_modules/", ".venv/"] },
  js.configs.recommended,
  { files: ["app/js/**/*.js"], languageOptions: { globals: globals.browser } },
  {
    files: ["app/sw.template.js"],
    // __ASSETS__ is replaced with the precache list by tools/build_app.py
    languageOptions: { globals: { ...globals.serviceworker, __ASSETS__: "readonly" } },
  },
  { files: ["tools/**/*.mjs", "*.js"], languageOptions: { globals: globals.node } },
  // the e2e test passes functions to the browser (page.evaluate)
  { files: ["tools/e2e.mjs"], languageOptions: { globals: { ...globals.node, ...globals.browser } } },

  // TypeScript: the type-aware recommended rules; src/ with the program of tsconfig.json (no Node types), the
  // tools with that of tsconfig.tools.json
  ...only([...SRC_TS, ...TOOLS_TS], tseslint.configs.recommendedTypeChecked),
  {
    files: [...SRC_TS, ...TOOLS_TS],
    rules: {
      // node:test's test() returns a promise that the runner itself waits for
      "@typescript-eslint/no-floating-promises": [
        "error",
        {
          allowForKnownSafeCalls: [
            { from: "package", package: "node:test", name: ["test", "describe", "it", "suite"] },
          ],
        },
      ],
    },
  },
  {
    files: SRC_TS,
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
  },
  {
    files: TOOLS_TS,
    languageOptions: {
      globals: globals.node,
      parserOptions: { project: "./tsconfig.tools.json", tsconfigRootDir: import.meta.dirname },
    },
  },

  // components: the recommended rules of eslint-plugin-svelte, and typescript-eslint's without types for
  // <script lang="ts"> (svelte-check type-checks them)
  ...only(SVELTE, tseslint.configs.recommended),
  ...only(SVELTE, svelte.configs.recommended),
  {
    files: SVELTE,
    languageOptions: { parserOptions: { parser: tseslint.parser, svelteConfig } },
    // `let { a } = $props()` and `let b = $derived(...)` as in Svelte's documentation; const everywhere else
    rules: { "prefer-const": "off", "svelte/prefer-const": "error" },
  },

  // no HTML from strings
  {
    files: SRC,
    rules: {
      "no-restricted-properties": [
        "error",
        ...HTML_PROPERTIES,
        { object: "document", property: "write", message: NO_HTML },
        { object: "document", property: "writeln", message: NO_HTML },
      ],
      "no-restricted-syntax": ["error", ...HTML_SYNTAX],
    },
  },
  { files: SVELTE, rules: { "svelte/no-at-html-tags": "error" } },

  // imports follow the layers: ui → app, i18n, domain; app → data, domain; data → domain; i18n → nothing (domain
  // types only); domain → nothing. src/main.ts, the composition root, may import every layer.
  layer("domain", ["data", "app", "platform", "ui", "i18n"], { svelte: true }),
  layer("data", ["app", "platform", "ui", "i18n"], { svelte: true }),
  layer("app", ["platform", "ui", "i18n"], { svelte: true }),
  layer("i18n", ["data", "app", "platform", "ui"], { svelte: true, domainTypes: true }),
  layer("platform", ["ui"]),
  layer("ui", ["data", "platform"]),
];
