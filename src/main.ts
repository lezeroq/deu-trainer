// The app's page (index.html): composes data, platform and the app, then mounts ui.
import { mount } from "svelte";
import { get } from "svelte/store";
import { createApp } from "./app/app.ts";
import type { DebugApi } from "./app/debug.ts";
import cards from "../data/speaking/cards.json";
import { createAi } from "./data/ai.ts";
import { createAddedSets, SETS_DB } from "./data/addedSets.ts";
import { createKeys } from "./data/keys.ts";
import { createSetFiles } from "./data/setFiles.ts";
import { createStore } from "./data/store.ts";
import { webCipher } from "./platform/cipher.ts";
import { debugClock } from "./platform/clock.ts";
import { browserFetch } from "./platform/fetch.ts";
import { indexedDbStore } from "./platform/indexeddb.ts";
import { browserPasskey } from "./platform/passkey.ts";
import { browserSpeech } from "./platform/speech.ts";
import { browserKeyValue, persistStorage } from "./platform/storage.ts";
import { browserTimers } from "./platform/timers.ts";
import { serviceWorkerUpdates } from "./platform/updates.ts";
// the tokens, then the page and the pieces of every screen, before the components' own styles (Decision 7)
import "./styles/tokens.css";
import "./styles/base.css";
import App from "./ui/App.svelte";
import { VERSION } from "./version.js";

const kv = browserKeyValue();
const DEBUG = new URLSearchParams(location.search).has("debug");
const clock = debugClock(kv, DEBUG);
const updates = serviceWorkerUpdates();
const abort = (): AbortController => new AbortController();
const realClock = { now: () => Date.now() };
const app = createApp({
  store: createStore(kv),
  addedSets: createAddedSets(indexedDbStore(SETS_DB)),
  setFiles: createSetFiles(browserFetch),
  clock,
  realClock,
  rng: Math.random,
  timers: browserTimers,
  speech: browserSpeech(),
  updates,
  version: VERSION,
  page: { href: location.href, baseURI: document.baseURI },
  debug: DEBUG ? clock : null,
  ai: createAi({ fetch: browserFetch, kv, timers: browserTimers, abort, now: realClock.now }),
  keys: createKeys({ kv, cipher: webCipher, passkey: browserPasskey, timers: browserTimers, now: realClock.now }),
  abort,
  cards, // data/speaking/cards.json, bundled (DESIGN 23.2)
});
if (app.debug) (window as Window & { da1?: DebugApi }).da1 = app.debug;

// ui routes on every hashchange after the boot
const booted = app.boot(location.hash);

// index.html's markup: the app's elements in <body>, before its <noscript>
const anchor = document.querySelector("body > noscript") ?? undefined;
mount(App, { target: document.body, anchor, props: { app, version: VERSION } });

// Once the app has started, ask to keep the storage and register the service worker, whose
// waiting version shows the update banner.
void booted.then(() => {
  if (get(app.shell.state).status !== "ready") return;
  persistStorage();
  updates.register(() => app.shell.updateReady());
});
