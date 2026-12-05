// The page of the new interface (app/next.html): composes data, platform and the app, then mounts ui.
import { mount } from "svelte";
import { createApp } from "./app/app.ts";
import type { DebugApi } from "./app/debug.ts";
import { createAddedSets, SETS_DB } from "./data/addedSets.ts";
import { createSetFiles } from "./data/setFiles.ts";
import { createStore } from "./data/store.ts";
import { debugClock } from "./platform/clock.ts";
import { browserFetch } from "./platform/fetch.ts";
import { indexedDbStore } from "./platform/indexeddb.ts";
import { browserSpeech } from "./platform/speech.ts";
import { browserKeyValue } from "./platform/storage.ts";
import { browserTimers } from "./platform/timers.ts";
import App from "./ui/App.svelte";

const kv = browserKeyValue();
const DEBUG = new URLSearchParams(location.search).has("debug");
const clock = debugClock(kv, DEBUG);
const app = createApp({
  store: createStore(kv),
  addedSets: createAddedSets(indexedDbStore(SETS_DB)),
  setFiles: createSetFiles(browserFetch),
  clock,
  realClock: { now: () => Date.now() },
  rng: Math.random,
  timers: browserTimers,
  speech: browserSpeech(),
  updates: { registered: () => false, update() {}, apply() {} }, // the service worker comes with the screens (phase 5)
  page: { href: location.href, baseURI: document.baseURI },
  debug: DEBUG ? clock : null,
});
if (app.debug) (window as Window & { da1?: DebugApi }).da1 = app.debug;
void app.boot(location.hash); // ui routes on every hashchange after it

const target = document.getElementById("app");
if (!target) throw new Error("#app is missing");
mount(App, { target });
