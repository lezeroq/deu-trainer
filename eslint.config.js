import js from "@eslint/js";
import svelte from "eslint-plugin-svelte";
import globals from "globals";
import tseslint from "typescript-eslint";

import svelteConfig from "./svelte.config.js";

// the TypeScript of tsconfig.json, the components, and everything of the new interface (docs/design/ARCHITECTURE.md)
const TS = ["src/**/*.ts", "tools/**/*.ts", "vite.config.ts"];
const SVELTE = ["src/**/*.svelte"];
const SRC = ["src/**/*.ts", "src/**/*.svelte"];

/** The given configs, each limited to `files`. */
const only = (files, configs) => configs.map((config) => ({ ...config, files }));

const NO_HTML = "No HTML from strings: build elements, or let Svelte do it (docs/design/ARCHITECTURE.md)";

/** `src/<layer>/` imports nothing from the `others` layers (nor from svelte, if `noSvelte`): ARCHITECTURE "Layers". */
function layer(name, others, noSvelte) {
  const what = [...others, ...(noSvelte ? ["svelte"] : [])].join(", ");
  const message = `src/${name}/ imports nothing from ${what} (docs/design/ARCHITECTURE.md, Layers)`;
  const patterns = [{ regex: `^(\\.\\./)+(${others.join("|")})(/|$)`, message }];
  if (noSvelte) patterns.push({ regex: "^svelte(/|$)", message });
  return {
    files: [`src/${name}/**/*.ts`, `src/${name}/**/*.svelte`],
    rules: { "no-restricted-imports": ["error", { patterns }] },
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

  // TypeScript: the type-aware recommended rules, with the program of tsconfig.json
  ...only(TS, tseslint.configs.recommendedTypeChecked),
  {
    files: TS,
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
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
  { files: ["tools/**/*.ts", "vite.config.ts"], languageOptions: { globals: globals.node } },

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
        { property: "innerHTML", message: NO_HTML },
        { property: "outerHTML", message: NO_HTML },
        { property: "insertAdjacentHTML", message: NO_HTML },
        { object: "document", property: "write", message: NO_HTML },
        { object: "document", property: "writeln", message: NO_HTML },
      ],
      "no-restricted-syntax": [
        "error",
        // Object.assign(el, { innerHTML }), and the like
        {
          selector: "Property:matches([key.name=/^(inner|outer)HTML$/], [key.value=/^(inner|outer)HTML$/])",
          message: NO_HTML,
        },
        // <div contenteditable bind:innerHTML={s}>
        { selector: "SvelteDirective[kind='Binding'][key.name.name=/^(inner|outer)HTML$/]", message: NO_HTML },
      ],
    },
  },
  { files: SVELTE, rules: { "svelte/no-at-html-tags": "error" } },

  // imports follow the layers; src/main.ts, the composition root, may import every layer
  layer("domain", ["data", "app", "platform", "ui", "i18n"], true),
  layer("data", ["app", "platform", "ui"], true),
  layer("app", ["platform", "ui"], true),
  layer("platform", ["ui"], false),
  layer("ui", ["data", "platform"], false),
];
