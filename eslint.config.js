import js from "@eslint/js";
import svelte from "eslint-plugin-svelte";
import globals from "globals";
import tseslint from "typescript-eslint";

import svelteConfig from "./svelte.config.js";

// the new interface (src/, tsconfig.json) and the TypeScript of the tools (tsconfig.tools.json)
const SRC_TS = ["src/**/*.ts"];
const TOOLS_TS = ["tools/**/*.ts", "vite.config.ts"];
const SVELTE = ["src/**/*.svelte"];
// Svelte's rune modules: TypeScript (so also in SRC_TS) that Svelte compiles, with $state and the other runes
const SVELTE_MODULES = ["src/**/*.svelte.ts"];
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
  ["document", "write"],
  ["document", "writeln"],
].map((p) =>
  typeof p === "string" ? { property: p, message: NO_HTML } : { object: p[0], property: p[1], message: NO_HTML },
);
// no-restricted-syntax and no-restricted-properties take one list per file, and the layer blocks below add
// theirs: each repeats these
const HTML_SYNTAX = [
  // Object.assign(el, { innerHTML }), const { outerHTML } = el, and the like
  "Property:matches([key.name=/^(innerHTML|outerHTML|srcdoc)$/], [key.value=/^(innerHTML|outerHTML|srcdoc)$/])",
  // window.document.write(s) (no-restricted-properties only knows document.write)
  "MemberExpression[object.property.name='document'][property.name=/^write(ln)?$/]",
  // <div contenteditable bind:innerHTML={s}>, <iframe srcdoc={s}>, <iframe {srcdoc}>
  "SvelteDirective[kind='Binding'][key.name.name=/^(innerHTML|outerHTML)$/]",
  "SvelteAttribute[key.name='srcdoc'], SvelteShorthandAttribute[key.name='srcdoc']",
].map((selector) => ({ selector, message: NO_HTML }));

// ---- no regex lookbehind: Safari before 16.4 cannot parse `(?<=` or `(?<!`, and a module holding one, so the app,
// would not load. Regex literals and RegExp(…) of a string or template; the layer blocks repeat these too
const NO_LOOKBEHIND = "No regex lookbehind ((?<= or (?<!): Safari before 16.4 cannot parse it";
const LOOKBEHIND = "/\\(\\?<[=!]/";
const REGEXP_CALL = ":matches(NewExpression, CallExpression)[callee.name='RegExp']";
const LOOKBEHIND_SYNTAX = [
  `Literal[regex.pattern=${LOOKBEHIND}]`,
  `${REGEXP_CALL} > Literal[value=${LOOKBEHIND}]`,
  `${REGEXP_CALL} > TemplateLiteral > TemplateElement[value.raw=${LOOKBEHIND}]`,
].map((selector) => ({ selector, message: NO_LOOKBEHIND }));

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

// ---- domain, data, app and i18n use no browser API and no ambient effect (docs/design/ARCHITECTURE.md, Layers) --
// The browser comes in through the interfaces of the layer's ports.ts, which platform implements; time and
// randomness come in as arguments. Allowed: new Date(x) with an argument, Date.UTC, Intl, the other built-ins of
// the language, and ALLOWED_GLOBALS. BROWSER_GLOBALS is the floor; the forbidden list (FORBIDDEN_GLOBALS) is it
// together with every browser global of the `globals` package (the DOM: addEventListener, matchMedia, scrollTo,
// SpeechSynthesisUtterance, queueMicrotask, Image and the rest), minus ALLOWED_GLOBALS.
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
// the browser globals that have no effect and no state of the page: pure helpers the domain may use
const ALLOWED_GLOBALS = new Set(["console", "URL", "URLSearchParams", "TextEncoder", "TextDecoder", "structuredClone"]);
const FORBIDDEN_GLOBALS = [...new Set([...BROWSER_GLOBALS, ...Object.keys(globals.browser)])].filter(
  (global) => !ALLOWED_GLOBALS.has(global),
);

/**
 * The rules that keep `src/<name>/` free of the browser, timers, the clock and randomness: no global of
 * FORBIDDEN_GLOBALS, by name or through globalThis (everything the browser defines except ALLOWED_GLOBALS).
 */
function pure(name) {
  const message = `src/${name}/ uses no browser API, timer, clock or randomness of its own: the browser through its ports, time and rng as arguments (docs/design/ARCHITECTURE.md, Layers)`;
  return {
    globals: FORBIDDEN_GLOBALS.map((global) => ({ name: global, message })),
    properties: [
      ["Date", "now"],
      ["Math", "random"],
      // globalThis.fetch(...) and the like
      ...FORBIDDEN_GLOBALS.map((global) => ["globalThis", global]),
    ].map(([object, property]) => ({ object, property, message })),
    syntax: [
      // the clock: new Date() and Date() without an argument (new Date(day) formats a given day)
      "NewExpression[callee.type='Identifier'][callee.name='Date'][arguments.length=0]",
      "CallExpression[callee.type='Identifier'][callee.name='Date']",
      // Intl.DateTimeFormat's format() / formatToParts() without a date read the clock; the selector cannot tell a
      // DateTimeFormat from another object, so every zero-argument .format() / .formatToParts() is refused in the
      // pure layers (f.format() and f["format"]()). Deliberate evasion (a stored method, Reflect.apply, a call
      // through another name) is not caught: the guard stops mistakes.
      "CallExpression[arguments.length=0][callee.type='MemberExpression'][callee.property.name=/^format(ToParts)?$/]",
      "CallExpression[arguments.length=0][callee.type='MemberExpression'][callee.property.value=/^format(ToParts)?$/]",
    ].map((selector) => ({ selector, message })),
  };
}

// ---- ui reads and writes through the app (docs/design/ARCHITECTURE.md, Layers) --------------------------------
// ui keeps no stored state and asks the network for nothing: the app's commands do (through data and platform), by
// name or through window, self or globalThis. And a binding (`bind:value={…}`) reaches only the component's own
// state: a view is the app's, never written by ui.
const UI_MESSAGE = "src/ui/ reads and writes through the app's commands (docs/design/ARCHITECTURE.md, Layers)";
const UI_STORAGE = ["localStorage", "sessionStorage", "indexedDB", "caches", "fetch", "XMLHttpRequest"];
const UI = {
  globals: UI_STORAGE.map((name) => ({ name, message: UI_MESSAGE })),
  // window.localStorage, self.caches, globalThis.fetch, window["fetch"], const { fetch } = window
  properties: ["window", "self", "globalThis"].flatMap((object) =>
    UI_STORAGE.map((property) => ({ object, property, message: UI_MESSAGE })),
  ),
  syntax: [
    {
      selector: "SvelteDirective[kind='Binding'][expression.type='MemberExpression']",
      message:
        "A binding to a property (bind:value={a.b}, bind:this={a[i]}) is refused: a component binds only a variable of its own ($state), never a part of a view, which the app changes through its commands (docs/design/ARCHITECTURE.md, Layers)",
    },
  ],
};

/**
 * `src/<name>/` imports nothing from the `others` layers nor from src/main.ts, the composition root; with `svelte`
 * nothing from svelte either; from the `typesOnly` layers only types; with `isPure` no browser API, timer, clock or
 * randomness (pure()); `globals`, `properties` and `syntax` add restricted globals, properties and syntax of the
 * layer's own.
 */
function layer(
  name,
  others,
  { svelte = false, typesOnly = [], isPure = false, globals = [], properties = [], syntax = [] } = {},
) {
  const what = [...others, ...(svelte ? ["svelte"] : []), "main.ts"].join(", ");
  const message = `src/${name}/ imports nothing from ${what} (docs/design/ARCHITECTURE.md, Layers)`;
  const rules = [{ selector: importsOf(into(others, true)), message }];
  if (svelte) rules.push({ selector: importsOf(/^svelte(\/|$)/), message });
  if (typesOnly.length)
    rules.push({
      selector: importsOf(into(typesOnly, false), true),
      message: `src/${name}/ imports only types from ${typesOnly.join(" and ")} (docs/design/ARCHITECTURE.md, Layers)`,
    });
  const files = [`src/${name}/**/*.ts`, `src/${name}/**/*.svelte`];
  if (!isPure)
    return {
      files,
      rules: {
        "no-restricted-syntax": ["error", ...HTML_SYNTAX, ...LOOKBEHIND_SYNTAX, ...rules, ...syntax],
        ...(globals.length ? { "no-restricted-globals": ["error", ...globals] } : {}),
        ...(properties.length ? { "no-restricted-properties": ["error", ...HTML_PROPERTIES, ...properties] } : {}),
      },
    };
  const impure = pure(name);
  return {
    files,
    rules: {
      "no-restricted-syntax": ["error", ...HTML_SYNTAX, ...LOOKBEHIND_SYNTAX, ...rules, ...impure.syntax, ...syntax],
      "no-restricted-properties": ["error", ...HTML_PROPERTIES, ...impure.properties, ...properties],
      "no-restricted-globals": ["error", ...impure.globals, ...globals],
    },
  };
}

/** eslint-plugin-svelte's recommended configs for src/: components, rune modules and the rules for both. */
function svelteRecommended() {
  return svelte.configs.recommended.map((config) => {
    // setup-for-svelte-script parses the rune modules (*.svelte.{js,ts}); the rest is for components or for both
    const isModules = config.files?.some((f) => f.endsWith(".svelte.ts"));
    const isComponents = config.files?.some((f) => f.endsWith(".svelte"));
    const files = isModules ? SVELTE_MODULES : isComponents ? SVELTE : [...SVELTE, ...SVELTE_MODULES];
    return { ...config, files };
  });
}

export default [
  // .claude/: agents' worktrees, other copies of the repo
  { ignores: ["build/", "dist/", "node_modules/", ".venv/", ".claude/"] },
  js.configs.recommended,
  {
    files: ["tools/sw.template.js"],
    // __ASSETS__ is replaced with the precache list by tools/build_app.py
    languageOptions: { globals: { ...globals.serviceworker, __ASSETS__: "readonly" } },
  },
  { files: ["tools/**/*.mjs", "*.js"], languageOptions: { globals: globals.node } },
  // the e2e tests pass functions to the browser (page.evaluate)
  {
    files: ["tools/e2e.mjs", "tools/e2e_lib.mjs", "tools/e2e_upgrade.mjs"],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },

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
  // <script lang="ts"> (svelte-check type-checks them); rune modules (*.svelte.ts): eslint-plugin-svelte's parser
  // and rules too, on top of the type-aware rules of SRC_TS
  ...only(SVELTE, tseslint.configs.recommended),
  ...svelteRecommended(),
  {
    files: [...SVELTE, ...SVELTE_MODULES],
    languageOptions: { parserOptions: { parser: tseslint.parser, svelteConfig } },
    // `let { a } = $props()` and `let b = $derived(...)` as in Svelte's documentation; const everywhere else
    rules: { "prefer-const": "off", "svelte/prefer-const": "error" },
  },

  // no HTML from strings, no regex lookbehind
  {
    files: SRC,
    rules: {
      "no-restricted-properties": ["error", ...HTML_PROPERTIES],
      "no-restricted-syntax": ["error", ...HTML_SYNTAX, ...LOOKBEHIND_SYNTAX],
    },
  },
  { files: SVELTE, rules: { "svelte/no-at-html-tags": "error" } },

  // imports follow the layers: ui → app, i18n, domain; app → data, domain; data → domain; i18n → nothing (domain
  // types only); platform → domain (data and app types only); domain → nothing. src/main.ts, the composition root,
  // may import every layer. Only platform and ui touch the browser.
  layer("domain", ["data", "app", "platform", "ui", "i18n"], { svelte: true, isPure: true }),
  layer("data", ["app", "platform", "ui", "i18n"], { svelte: true, isPure: true }),
  layer("app", ["platform", "ui", "i18n"], { svelte: true, isPure: true }),
  layer("i18n", ["data", "app", "platform", "ui"], { svelte: true, typesOnly: ["domain"], isPure: true }),
  layer("platform", ["ui"], { typesOnly: ["data", "app"] }),
  layer("ui", ["data", "platform"], UI),

  // src/ is TypeScript: a .js, .mjs or .cjs file there (a *.svelte.js rune module too) is an error. Each is read as
  // a module, so that `export` in a .cjs file gets this message rather than a parsing error.
  {
    files: ["src/**/*.js", "src/**/*.mjs", "src/**/*.cjs"],
    languageOptions: { sourceType: "module" },
    rules: {
      "no-restricted-syntax": [
        "error",
        { selector: "Program", message: "src/ is TypeScript: name the file .ts (docs/design/ARCHITECTURE.md)" },
      ],
    },
  },
];
