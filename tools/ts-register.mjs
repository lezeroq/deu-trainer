// `node --import ./tools/ts-register.mjs --test <file>.ts`: runs .ts tests on any Node 22 (see ts-hooks.mjs).
import { register } from "node:module";

register("./ts-hooks.mjs", import.meta.url);
// errors point at the lines of the .ts file (ts-hooks.mjs adds an inline source map)
process.setSourceMapsEnabled(true);
