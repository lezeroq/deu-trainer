// The types of builtin_sets.mjs, for the TypeScript that imports it (tools/test-built.ts).
import type { Title, SetFile } from "../src/domain/types.ts";

/** An entry of data/sets/index.json (tools/build_app.py). */
export interface BuiltinEntry {
  id: string;
  title: Title;
  file: string;
  default: boolean;
  count: number;
}

/** The built-in sets of the build in `web` (default dist), each through the app's check. */
export function loadBuiltinSets(web?: string): { index: BuiltinEntry[]; sets: SetFile[]; builtinSets: string[] };
