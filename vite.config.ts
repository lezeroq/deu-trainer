// Vite builds the app's one page, index.html at the repository root (src/main.ts), and copies public/ (the manifest
// and icons/) to the same paths. tools/build_app.py runs it from the repository root with `--outDir <out>`, then
// writes the rest of the build into the same folder: set-format.txt, the data, js/version.js and sw.js. Paths here
// are relative to the repository root.
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig, type Plugin } from "vite";

// src/main.ts imports "./version.js", which build_app.py writes after the build (it holds the hash of the built
// files): it stays a run-time import. The script is written to js/, so the bundle imports "./version.js" next to
// it, js/version.js. (Rollup's `external` would keep the import relative to the source, "../src/version.js"; a
// resolved id with `external: "relative"` is written as it is.)
const VERSION_IMPORTERS = ["/src/main.ts"];
function versionJs(): Plugin {
  return {
    name: "version-js",
    resolveId(id, importer) {
      if (id !== "./version.js" || !importer) return null;
      const from = importer.replaceAll("\\", "/");
      return VERSION_IMPORTERS.some((p) => from.endsWith(p)) ? { id: "./version.js", external: "relative" } : null;
    },
  };
}

export default defineConfig({
  base: "./",
  // public/ (manifest.webmanifest, icons/) is copied to the same paths: the page links them with `vite-ignore`, and
  // their URLs never change. Vite copies its dotfiles too; build_app.py removes them
  publicDir: "public",
  plugins: [svelte(), versionJs()],
  build: {
    // build_app.py passes the real one; this default keeps a bare `npx vite build` out of dist/
    outDir: "build/vite",
    emptyOutDir: true,
    rollupOptions: {
      // the name keeps the page's script js/index-<hash>.js
      input: { index: "index.html" },
      output: {
        entryFileNames: "js/[name]-[hash].js",
        chunkFileNames: "js/[name]-[hash].js",
      },
    },
  },
});
