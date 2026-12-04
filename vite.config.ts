// Vite builds the two pages of app/: index.html (today's app, app/js/app.js as it is) and next.html (the new
// interface, src/main.ts). tools/build_app.py runs it from the repository root with `--outDir <out>`, then writes
// the rest of the build into the same folder: icons/, manifest.webmanifest, set-format.txt, the data,
// js/version.js and sw.js. Paths here are relative to the repository root, except those Vite resolves from `root`.
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";

export default defineConfig({
  root: "app",
  base: "./",
  // icons/ and manifest.webmanifest keep their paths: the pages link them with `vite-ignore` and build_app.py
  // copies them
  publicDir: false,
  plugins: [svelte({ configFile: "../svelte.config.js" })],
  build: {
    // build_app.py passes the real one; this default keeps a bare `npx vite build` out of dist/ and app/
    outDir: "../build/vite",
    emptyOutDir: true,
    rollupOptions: {
      input: { index: "app/index.html", next: "app/next.html" },
      // app/js/app.js imports "./version.js", which build_app.py writes after the build (it holds the hash of
      // the built files): it stays a run-time import, and the scripts are written to js/, so it is js/version.js
      external: (id, importer) => id === "./version.js" && !!importer?.endsWith("/app/js/app.js"),
      output: {
        entryFileNames: "js/[name]-[hash].js",
        chunkFileNames: "js/[name]-[hash].js",
      },
    },
  },
});
