// The app over data and the ports: createApp builds the context every module gets and
// the modules; `boot` loads the progress and the sets, without the browser's part (theme, language,
// navigator.storage.persist, the service worker, which main.ts and ui do). It routes to the address it is given once
// the sets it needs are there, so the first change signal comes on the tab the page opened on (only home and the
// statistics wake, DESIGN 21.1).
import * as E from "../domain/engine.ts";
import * as SE from "../domain/sets.ts";
import { createCatalog, fileTitle } from "./catalog.ts";
import type { BuiltinEntry, SetEntry } from "./catalog.ts";
import type { Stored } from "../data/store.ts";
import type { AppDeps, AppState, Ctx } from "./context.ts";
import { createAiScreen, keysStart } from "./ai.ts";
import type { AiScreen } from "./ai.ts";
import { createDebug } from "./debug.ts";
import type { DebugApi } from "./debug.ts";
import { createHome } from "./home.ts";
import type { Home } from "./home.ts";
import { createHub } from "./observable.ts";
import { createPeek } from "./peek.ts";
import type { Peek } from "./peek.ts";
import { createRun } from "./run.ts";
import type { Run } from "./run.ts";
import { createSettings } from "./settings.ts";
import type { SettingsScreen } from "./settings.ts";
import { createSets } from "./sets.ts";
import type { SetsScreen } from "./sets.ts";
import { createSpeak, speakStart } from "./speak.ts";
import type { SpeakScreen } from "./speak.ts";
import { createShell, createToaster, createUpdateCheck, createVersionCheck } from "./shell.ts";
import type { Shell } from "./shell.ts";
import { createStatistics } from "./statistics.ts";
import type { Statistics } from "./statistics.ts";
import { createTime } from "./time.ts";
import type { Time } from "./time.ts";
import { createWords, LIST_PAGE } from "./words.ts";
import type { Words } from "./words.ts";

export interface App {
  boot(hash: string): Promise<void>; // `hash`: location.hash at start; a failed start routes nowhere
  shell: Shell;
  run: Run;
  home: Home;
  words: Words;
  peek: Peek;
  stats: Statistics;
  settings: SettingsScreen;
  sets: SetsScreen;
  speak: SpeakScreen;
  ai: AiScreen;
  time: Time;
  debug: DebugApi | null; // the `da1` helpers, with ?debug only
}

export function createApp(deps: AppDeps): App {
  const { store } = deps;
  const S = store.S;
  // A command marks the parts it changed; they are written once, when it ends (its changed(), or flush). A write that
  // fails is not tried again by itself: another copy of the app may have stored since (DESIGN 21.1).
  const dirty = new Set<keyof Stored>();
  const save: Ctx["save"] = (...keys) => keys.forEach((k) => dirty.add(k));
  let saveFailed = false;
  function flush(): void {
    if (!dirty.size) return;
    const keys = [...dirty];
    dirty.clear();
    if (!store.save(...keys)) saveFailed = true;
  }
  const state: AppState = {
    status: "loading",
    hidden: false,
    tab: "learn",
    welcome: false,
    toast: null,
    toastUndo: null,
    update: false,
    server: null,
    checking: false,
    voice: false,
    run: null,
    hints: new Set(),
    undo: null,
    lastSentence: new Map(),
    lastBlanks: new Map(),
    calSel: null,
    wordId: null,
    words: { filter: "all", term: "", limit: LIST_PAGE },
    peek: null,
    confirm: null,
    sets: { msg: null, confirm: null, link: "", busy: false, syncing: null, unread: false },
    speak: speakStart(),
    aiTest: null,
    aiKeys: keysStart(),
    aiLogErrors: false,
  };
  const today = (): string => E.dayKey(new Date(deps.clock.now()));
  const catalog = createCatalog({
    S,
    save,
    setFiles: deps.setFiles,
    toast: (t) => toaster.toast(t),
    welcome: () => state.welcome,
  });
  // Every change signal ends a command: what it changed is written before any view computes. A write that failed, here
  // or in a direct flush since the last signal, is told once per visit (DESIGN 21): after a direct flush nothing draws.
  // Not while the page is hidden, where a toast's end is a signal too: nobody would see it.
  let saveFailTold = false;
  const hub = createHub(() => {
    flush();
    if (!saveFailed || saveFailTold || state.hidden) return;
    saveFailTold = true;
    toaster.toast({ code: "save.fail" });
  });
  const toaster = createToaster({ state, timers: deps.timers, changed: () => hub.changed() });
  // Home and the statistics show the due words awake (DESIGN 21.1): the commands that show them (a route, the page
  // shown again, a run closed) wake them and save that; a run fills the screen and shows neither.
  function wake(): void {
    if (state.run || (state.tab !== "learn" && state.tab !== "stats")) return;
    if (E.wake(S.learn, today(), catalog.order, (id) => catalog.trackOf(id), deps.clock.now())) save("learn");
  }

  const c: Ctx = {
    deps,
    S,
    save,
    flush,
    wake,
    state,
    catalog,
    hub,
    today,
    engineCtx: () => ({
      order: catalog.order,
      today: today(),
      rng: deps.rng,
      now: deps.clock.now(),
      track: (id) => catalog.trackOf(id),
      target: S.settings.retention,
    }),
    toast: (t) => toaster.toast(t),
    hideToast: () => toaster.hide(),
  };

  // An hour without use wiped the AI keys in memory (a key typed for the setup too): the screens show it.
  deps.keys.onLock(() => hub.changed());
  const time = createTime(c);
  const updateCheck = createUpdateCheck(deps); // the last check starts now, in real time
  const versions = createVersionCheck(c);

  const failed = (): void => {
    state.status = "failed";
    hub.changed();
  };

  // Once the start has ended, ready or failed, the server is asked for its version (DESIGN 19): a newer one shows
  // the banner, which also helps a version that cannot start.
  // The AI keys' setup method is found then too: a passkey where the device has one, else a passphrase.
  async function boot(hash: string): Promise<void> {
    await start(hash);
    void versions.ask();
    void deps.keys.canPasskey().then((passkey) => {
      state.aiKeys.method ??= passkey ? "passkey" : "passphrase";
      hub.changed();
    });
  }

  async function start(hash: string): Promise<void> {
    let index, added;
    try {
      [index, added] = await Promise.all([deps.setFiles.loadIndex(), deps.addedSets.loadAddedSets()]);
    } catch {
      return failed();
    }
    const entries: SetEntry[] = index.map((e): BuiltinEntry => ({
      id: e.id,
      builtin: true,
      default: !!e.default,
      title: e.title,
      count: e.count,
      file: e.file,
      set: null,
      loading: null,
    }));
    for (const rec of added.sets) {
      if (entries.some((e) => e.id === rec.id)) continue; // a built-in set with the same id wins
      const res = SE.checkSet(rec.file);
      entries.push({
        id: rec.id,
        builtin: false,
        default: true,
        title: res.set?.title ?? fileTitle(rec.file) ?? rec.id,
        set: res.set,
        rec,
        problems: res.set ? null : res.problems,
      });
    }
    catalog.setList(entries);
    // Added sets that could not be read (DESIGN 21): a toast, and no preset to add in this visit.
    if (added.failed) {
      state.sets.unread = true;
      toaster.toast({ code: "sets.readFail" });
    }
    // First start (DESIGN 10.6): no set is on until the learner switches the default set on in the window. The
    // choice is stored only when the window is answered (catalog: `welcome`), so a device that leaves the app first,
    // or a setting changed under the window, does not end it.
    const defaults = entries.filter((e) => e.builtin && e.default).map((e) => e.id);
    if (defaults.length && store.isFirstStart(defaults)) state.welcome = true;
    // The enabled built-in sets load now, the others 300 ms later.
    try {
      await Promise.all(
        catalog.sets.filter((e): e is BuiltinEntry => e.builtin && catalog.setOn(e)).map((e) => catalog.loadBuiltin(e)),
      );
    } catch {
      return failed();
    }
    catalog.rebuild();
    state.voice = deps.speech.hasVoice();
    deps.speech.onVoicesChanged(() => {
      const had = state.voice;
      state.voice = deps.speech.hasVoice();
      if (had !== state.voice) hub.changed();
    });
    state.status = "ready";
    shell.route(hash); // the first change signal
    if (!catalog.allLoaded)
      deps.timers.after(300, () => {
        catalog
          .loadAllBuiltins()
          .catch(() => {})
          .finally(() => {
            catalog.allLoaded = true;
            catalog.rebuild();
            hub.changed();
          });
      });
  }

  const shell = createShell(c, time, updateCheck, versions);
  const run = createRun(c, (tab) => shell.go(tab));
  return {
    boot,
    shell,
    run,
    home: createHome(c),
    words: createWords(c, run),
    peek: createPeek(c),
    stats: createStatistics(c),
    settings: createSettings(c),
    sets: createSets(c),
    speak: createSpeak(c),
    ai: createAiScreen(c),
    time,
    debug: deps.debug ? createDebug(c, deps.debug, updateCheck, run) : null,
  };
}
