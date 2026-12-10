// The service worker (sw.js next to the page) and the app's own server as the app's Updates (src/app/ports.ts), as
// app.js's registerSW, checkForUpdate and update-reload do it, and the version asked of the server (DESIGN 19).
// `register` registers the worker once the app has started; `onReady` hears of a new version waiting: one found
// waiting at registration while a controller exists, or one installed later while a controller exists.
import type { Updates } from "../app/ports.ts";

export interface SwUpdates extends Updates {
  register(onReady: () => void): void;
}

// The prefix of the app's cache names (tools/sw.template.js: "da1-" + VERSION).
const CACHE_PREFIX = "da1-";

export function serviceWorkerUpdates(): SwUpdates {
  let reg: ServiceWorkerRegistration | null = null;
  return {
    register(onReady) {
      if (!("serviceWorker" in navigator)) return;
      const sw = navigator.serviceWorker;
      // The first service worker only takes over a page that is already up to date (clients.claim()), so just a
      // change of an existing controller, i.e. an update, possibly accepted in another tab, reloads.
      let hadController = !!sw.controller;
      let reloading = false;
      sw.addEventListener("controllerchange", () => {
        if (!hadController) hadController = true;
        else if (!reloading) {
          reloading = true;
          location.reload();
        }
      });
      sw.register("sw.js")
        .then((r) => {
          reg = r;
          if (r.waiting && sw.controller) onReady();
          r.addEventListener("updatefound", () => {
            const w = r.installing;
            w?.addEventListener("statechange", () => {
              if (w.state === "installed" && sw.controller) onReady();
            });
          });
        })
        .catch(() => {});
    },
    registered: () => reg !== null,
    update() {
      reg?.update().catch(() => {});
    },
    waiting: () => !!reg?.waiting,
    installed() {
      const w = reg?.installing;
      if (!w) return Promise.resolve(false);
      return new Promise((resolve) => {
        const seen = (): void => {
          if (w.state === "installing") return;
          w.removeEventListener("statechange", seen);
          resolve(w.state !== "redundant");
        };
        w.addEventListener("statechange", seen);
        seen();
      });
    },
    apply() {
      const w = reg?.waiting;
      if (w) w.postMessage("skipWaiting");
      else location.reload();
    },
    // `no-store`: past the browser's cache, and the service worker passes it to the network (sw.template.js)
    versionFile: () =>
      fetch("js/version.js", { cache: "no-store" })
        .then((r) => (r.ok ? r.text() : null))
        .catch(() => null),
    reachable: () =>
      fetch("./", { cache: "no-store" }).then(
        (r) => r.ok,
        () => false,
      ),
    // The page then comes from the network and registers a new worker, which precaches as on a first visit. Only
    // this page's registration goes: another app of the same origin keeps its own. Whatever fails, it reloads.
    reinstall() {
      const clear = async (): Promise<void> => {
        if ("caches" in window)
          for (const k of await caches.keys()) if (k.startsWith(CACHE_PREFIX)) await caches.delete(k);
        if ("serviceWorker" in navigator) {
          const r = reg ?? (await navigator.serviceWorker.getRegistration());
          await r?.unregister();
        }
      };
      void clear()
        .catch(() => {})
        .then(() => location.reload());
    },
  };
}
