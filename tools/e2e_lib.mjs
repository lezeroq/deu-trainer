// What the browser tests share (tools/e2e.mjs, tools/e2e_upgrade.mjs): the host's way of serving a build, a test
// server that can go off the network, the document script that makes every page the same in every run, the page's
// preparation and what a page reports.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

export const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".txt": "text/plain; charset=utf-8",
};

// A blank page of the app's origin, for the tests alone: the build has no file at this path.
export const BLANK_PATH = "/__e2e-blank";
// The blank page in `p`, opened past the service worker (as a hard reload does), so that no app code runs and the
// page is no client of the app's worker, whose scope is the whole origin: from it the tests write and read the
// origin's storage, and read the worker's state without holding a version back.
export async function blankPage(p, base) {
  await p.setBypassServiceWorker(true);
  await p.goto(new URL(BLANK_PATH, base).href);
  await p.setBypassServiceWorker(false);
  if (await p.evaluate(() => !!navigator.serviceWorker.controller)) throw new Error("the blank page has a controller");
}

// A file of the build in `root` (an absolute path) as the host serves it; BLANK_PATH is the blank page.
export function serveFile(root, req, res) {
  const url = new URL(req.url, "http://x");
  if (url.pathname === BLANK_PATH) {
    res.writeHead(200, { "content-type": "text/html" });
    // no icon: the browser asks for none (a missing /favicon.ico would be a failed response)
    return res.end('<!doctype html><title>e2e</title><link rel="icon" href="data:,">');
  }
  const rel = decodeURIComponent(url.pathname);
  let file = path.join(root, rel);
  if (!file.startsWith(root)) return res.writeHead(403).end();
  // HTML as the host serves it (wrangler.jsonc, "html_handling": "auto-trailing-slash"): x.html redirects to x
  // (dir/index.html to dir/), a folder without its slash to dir/, and x is served from x.html
  const isFile = (f) => fs.existsSync(f) && fs.statSync(f).isFile();
  const redirect = (to) => res.writeHead(307, { location: to + url.search }).end();
  if (rel.endsWith(".html") && isFile(file))
    return redirect(url.pathname.replace(/\/index\.html$/, "/").replace(/\.html$/, ""));
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) {
    if (!rel.endsWith("/")) return redirect(url.pathname + "/");
    file = path.join(file, "index.html");
  } else if (!path.extname(rel) && isFile(file + ".html")) file += ".html";
  if (!fs.existsSync(file)) return res.writeHead(404).end("not found");
  res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
}

// A test server that answers with `handle(req, res)`, and `offline(p, on)`, which takes page `p` and the server off
// the network (or back): the page's offline mode (setOfflineMode) does not reach the service worker's own fetches, so
// while `net.offline` is set the server drops every connection without an answer. An offline check then passes only
// on what the service worker has cached.
export function testServer(handle) {
  const net = { offline: false };
  const server = http.createServer((req, res) => (net.offline ? req.socket.destroy() : handle(req, res)));
  const offline = async (p, on) => {
    net.offline = on;
    await p.setOfflineMode(on);
  };
  return { server, net, offline };
}

// Runs in every new document of a prepared page, before the page's own scripts. `Date` becomes a subclass whose
// `new Date()` and `Date.now()` give `now` (with `tick`, `now` plus the time since the document started); any other
// use of `Date` is the real one. `Math.random` is mulberry32 from `seed`. With `still` no element shows a caret.
export function determinism({ now, seed, still, tick }) {
  const Real = Date;
  // with `tick` the clock restarts at `now` in every new document (a reload or a navigation goes back to it)
  const start = performance.now();
  const clock = tick ? () => now + Math.floor(performance.now() - start) : () => now;
  class Frozen extends Real {
    constructor(...args) {
      if (args.length) super(...args);
      else super(clock());
    }
    static now() {
      return clock();
    }
    // a date made by the browser itself (structuredClone, IndexedDB) is a Date too
    static [Symbol.hasInstance](x) {
      return x instanceof Real;
    }
  }
  // `Date()` called as a function gives the current time as a string, as the real one does
  window.Date = new Proxy(Frozen, { apply: () => new Real(clock()).toString() });
  let a = seed >>> 0;
  Math.random = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  if (still)
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = "* { caret-color: transparent !important; }";
      document.head.append(style);
    });
}

// A page as the tests open it: phone size with touch, the time zone `tz`, the frozen clock at `now` (with `tick` it
// runs on from there) and the random sequence of `seed` (determinism); with `still` no motion and no caret.
export async function preparePage(p, { now, seed, tz, still, tick }) {
  await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.emulateTimezone(tz);
  await p.emulateMediaFeatures(still ? [{ name: "prefers-reduced-motion", value: "reduce" }] : []);
  await p.evaluateOnNewDocument(determinism, { now, seed, still, tick: !!tick });
}

// A request the page left behind: the app's own js/version.js (DESIGN 19), asked at the start and on every return to
// the foreground, cut short (`net::ERR_ABORTED`) by a navigation or a page closed while it was on its way.
export const leftBehind = (r) =>
  r.failure()?.errorText === "net::ERR_ABORTED" && new URL(r.url()).pathname.endsWith("/js/version.js");

// What a page reports into `problems`: console errors, crashes and failed responses; `label` names a page other than
// the main one in its problems. A load that fails without an answer (`net::…`) is the main page's `requestfailed`
// handler's; on the other pages (`net`) its console line is reported, unless it is a navigation cut short
// (`net::ERR_ABORTED`).
export function watch(p, problems, label = "", { net = false } = {}) {
  const at = label ? ` (${label})` : "";
  p.on("console", (m) => {
    const t = m.text();
    // a failed response is reported (or allowed) by the "response" handler below
    const failedLoad = t.startsWith("Failed to load resource");
    const netFailure = failedLoad && t.includes("net::") && !t.includes("net::ERR_ABORTED");
    if (m.type() === "error" && (!failedLoad || (net && netFailure))) problems.push(`console${at}: ${t}`);
  });
  p.on("pageerror", (e) => problems.push(`pageerror${at}: ${e.message}`));
  // the test asks for one missing set file on purpose; any other failed response is a problem
  p.on("response", (r) => {
    if (r.status() >= 400 && !r.url().endsWith("/sets/missing.json"))
      problems.push(`HTTP ${r.status()}${at}: ${r.url()}`);
  });
}
