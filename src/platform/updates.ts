// The service worker (sw.js next to the page) as the app's Updates (src/app/ports.ts), as app.js's registerSW,
// checkForUpdate and update-reload do it. `register` registers it once the app has started; `onReady` hears of a
// new version waiting: one found waiting at registration while a controller exists, or one installed later while
// a controller exists.
import type { Updates } from "../app/ports.ts";

export interface SwUpdates extends Updates {
  register(onReady: () => void): void;
}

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
    apply() {
      const w = reg?.waiting;
      if (w) w.postMessage("skipWaiting");
      else location.reload();
    },
  };
}
