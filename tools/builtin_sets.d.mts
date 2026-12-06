// The types of builtin_sets.mjs, for the TypeScript that imports it (tools/test-built.ts).
import type { SetIndexEntry } from "../src/data/setFiles.ts";
import type { SetFile } from "../src/domain/types.ts";

/** The built-in sets of the build in `web` (default dist), each through the app's check. */
export function loadBuiltinSets(web?: string): { index: SetIndexEntry[]; sets: SetFile[]; builtinSets: string[] };
