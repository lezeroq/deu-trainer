// Module hook that lets Node run the .ts tests: `node --import ./tools/ts-register.mjs --test <file>.ts`.
//
// Official Node 22 builds strip types themselves, but Ubuntu's `nodejs` package is built without that
// (ERR_NO_TYPESCRIPT), so the tests bring their own: every .ts file is transpiled with the pinned `typescript`.
// The hook answers before Node's default loader (shortCircuit), so on a Node that can strip types its own
// stripping never runs and both builds run the same code. Resolution needs nothing extra: imports name the
// `.ts` file in full (allowImportingTsExtensions), and only loading differs.
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import ts from "typescript";

/** @type {ts.FormatDiagnosticsHost} */
const HOST = { getCanonicalFileName: (f) => f, getCurrentDirectory: () => process.cwd(), getNewLine: () => "\n" };

/** @type {import("node:module").LoadHook} */
export async function load(url, context, nextLoad) {
  if (!url.startsWith("file:") || !url.endsWith(".ts")) return nextLoad(url, context);
  const fileName = fileURLToPath(url);
  const source = await readFile(fileName, "utf8");
  const { outputText, diagnostics = [] } = ts.transpileModule(source, {
    fileName,
    reportDiagnostics: true,
    // the settings of tsconfig.json that change the output; types are erased, nothing else is rewritten
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      verbatimModuleSyntax: true,
      inlineSourceMap: true,
    },
  });
  // syntax errors only (transpileModule checks no types); without this the test would fail later, less clearly
  if (diagnostics.length > 0)
    throw new SyntaxError(`cannot transpile ${fileName}:\n${ts.formatDiagnostics(diagnostics, HOST)}`);
  return { format: "module", source: outputText, shortCircuit: true };
}
