<script lang="ts">
  // The shell (app.js's render, route and the document listeners; Decisions 2, 5 and 9 of the phase-5 plan): the
  // top bar with the tab's title, #view with the screen of the state, the tab bar, the toast, the update banner,
  // the first-start window in #modal and #peek. main.ts mounts it into <body>, before index.html's <noscript>.
  import { onDestroy, onMount } from "svelte";
  import type { App } from "../app/app.ts";
  import type { ShellView } from "../app/shell.ts";
  import { dropFocus } from "./actions/focus.ts";
  import { applyKey, keyCommand } from "./actions/keys.ts";
  import type { KeyTarget } from "./actions/keys.ts";
  import { showTab, toTop } from "./actions/nav.ts";
  import { watchViewport } from "./actions/viewport.ts";
  import { provideUi } from "./context.ts";
  import { setLanguage, t } from "./i18n.svelte.ts";
  import PeekSheet from "./parts/PeekSheet.svelte";
  import TabBar from "./parts/TabBar.svelte";
  import Toast from "./parts/Toast.svelte";
  import UpdateBanner from "./parts/UpdateBanner.svelte";
  import Welcome from "./parts/Welcome.svelte";
  import Drills from "./screens/Drills.svelte";
  import Exercise from "./screens/Exercise.svelte";
  import Home from "./screens/Home.svelte";
  import Sets from "./screens/Sets.svelte";
  import Settings from "./screens/Settings.svelte";
  import Stats from "./screens/Stats.svelte";
  import Words from "./screens/Words.svelte";

  interface Props {
    app: App;
    version: string;
  }

  // the app and the version are given once, when main.ts mounts the page
  const props: Props = $props();
  // svelte-ignore state_referenced_locally
  const ui = { app: props.app, version: props.version };
  const { app } = ui;
  provideUi(ui);

  // The language, the page's title and the theme (app.js's applyLang and applyTheme), before any view computes:
  // the shell's view is subscribed first, and the hub calls its subscribers first at every change.
  const offDocument = app.shell.state.subscribe((v: ShellView) => {
    setLanguage(v.lang);
    document.documentElement.lang = String(v.lang);
    document.title = t("app.title");
    const root = document.documentElement;
    if (v.theme === "light" || v.theme === "dark") root.dataset.theme = v.theme;
    else delete root.dataset.theme;
  });
  onDestroy(offDocument);

  const shell = app.shell.state;
  const run = app.run.state;
  const peek = app.peek.state;

  const ready = $derived($shell.status === "ready");
  const bars = $derived(ready && !$shell.focus);
  const title = $derived(
    $shell.tab === "sets" ? t("sets.title") : $shell.tab === "drills" ? t("drills.title") : t(`tab.${$shell.tab}`),
  );
  const welcome = $derived($shell.welcome && !$shell.focus ? $shell.welcome : null);

  // A run fills the screen: no bars, the view's own spacing.
  $effect(() => {
    document.body.classList.toggle("focus", $shell.focus);
  });

  // The page goes to its top when another screen, exercise or the done screen shows (app.js's render(true)).
  const screen = $derived(`${$shell.tab} ${$shell.focus} ${$run?.seq ?? ""} ${$run?.done ?? ""}`);
  $effect(() => {
    if (screen) scrollTo(0, 0);
  });

  // What a key was pressed on (Decision 10): a button, or a tappable word of a sentence, which acts as one; a field.
  const targetOf = (el: EventTarget | null): KeyTarget =>
    !(el instanceof Element)
      ? "other"
      : el.matches('button, [role="button"]')
        ? "button"
        : el.matches("input, textarea")
          ? "input"
          : "other";
  // app.js's keydown listener through the keyboard map
  function keydown(e: KeyboardEvent): void {
    const press = { key: e.key, meta: e.metaKey, ctrl: e.ctrlKey, alt: e.altKey, target: targetOf(e.target) };
    const hit = keyCommand(press, $run, $peek !== null);
    if (!hit) return;
    if (hit.prevent) e.preventDefault();
    const before = $run;
    applyKey(hit.cmd, app.run, app.peek);
    // app.js drew the screen anew after each of these (a key that tapped a button: its click), unless the command
    // did nothing (a letter with no blank left); closing the peek redraws only the peek
    if (hit.cmd.kind !== "peekClose" && $run !== before) dropFocus();
  }

  onMount(() => {
    const interacted = (): void => app.time.interacted();
    const visibility = (): void => {
      const visible = document.visibilityState === "visible";
      app.shell.visibility(visible);
      if (visible && !$run) dropFocus(); // app.js drew the screen again, outside a run
    };
    const routed = (): void => {
      app.shell.route(location.hash);
      toTop();
    };
    // Another copy of the app stored progress (DESIGN 21): a run that ends goes home, and the address bar with it.
    const stored = (e: StorageEvent): void => {
      const before = $run;
      app.shell.storageChanged(e.key);
      if (before && !$run) showTab($shell.tab);
    };
    for (const ev of ["pointerdown", "keydown", "input"]) document.addEventListener(ev, interacted, { passive: true });
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("hashchange", routed);
    window.addEventListener("storage", stored);
    document.addEventListener("keydown", keydown);
    const unwatch = watchViewport();
    return () => {
      unwatch();
      document.removeEventListener("keydown", keydown);
      for (const ev of ["pointerdown", "keydown", "input"]) document.removeEventListener(ev, interacted);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("hashchange", routed);
      window.removeEventListener("storage", stored);
    };
  });
</script>

<div class="app">
  <header class="topbar" id="topbar">
    {#if bars}<h1 class="tb-title">{title}</h1>{/if}
  </header>
  <main id="view" class="view">
    {#if $shell.status === "loading"}<p class="loading">{t("loading")}</p>{:else if $shell.status === "failed"}<p
        class="empty"
      >
        {t("error.load")}
      </p>{:else if $run}<Exercise />{:else if $shell.tab === "learn"}<Home />{:else if $shell.tab === "drills"}<Drills
      />{:else if $shell.tab === "words"}<Words />{:else if $shell.tab === "stats"}<Stats
      />{:else if $shell.tab === "settings"}<Settings />{:else if $shell.tab === "sets"}<Sets />{/if}
  </main>
  <TabBar tab={$shell.tab} show={bars} />
</div>
<Toast toast={$shell.toast} />
<UpdateBanner show={$shell.update} />
<div class="modal" id="modal" hidden={!welcome}>
  {#if welcome}<Welcome sets={welcome.sets} />{/if}
</div>
<div id="peek">
  {#if $peek}<PeekSheet peek={$peek} />{/if}
</div>

<style>
  .app {
    min-height: 100vh;
    min-height: 100dvh;
    display: flex;
    flex-direction: column;
  }
  .topbar {
    position: sticky;
    top: 0;
    z-index: 20;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--gap-xl);
    padding: calc(env(safe-area-inset-top) + 10px) var(--gutter-r) 10px var(--gutter-l);
    background: color-mix(in srgb, var(--bg) 86%, transparent);
    -webkit-backdrop-filter: saturate(180%) blur(18px);
    backdrop-filter: saturate(180%) blur(18px);
    border-bottom: 0.5px solid var(--line);
  }
  .topbar:empty {
    display: none;
  }
  .tb-title {
    margin: 0;
    font: 700 28px/1.1 var(--round);
    letter-spacing: -0.01em;
  }
  .view {
    flex: 1;
    width: 100%;
    max-width: 680px;
    margin: 0 auto;
    padding: 16px var(--gutter-r) calc(var(--tabbar) + env(safe-area-inset-bottom) + 28px) var(--gutter-l);
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-width: 0;
  }
  .view > :global(*) {
    min-width: 0;
  }
  .loading {
    padding: 40px 0;
    text-align: center;
    color: var(--muted);
  }
  :global(body.focus) .view {
    padding-top: calc(env(safe-area-inset-top) + 8px);
    padding-bottom: calc(env(safe-area-inset-bottom) + 110px);
    gap: var(--gap-xl);
  }
  @media (min-width: 700px) {
    .tb-title {
      font-size: 30px;
    }
  }
  .modal {
    position: fixed;
    inset: 0;
    z-index: 40;
    display: grid;
    place-items: center;
    padding: 24px var(--gutter-r) 24px var(--gutter-l);
    background: rgb(0 0 0 / 35%);
  }
  .modal[hidden] {
    display: none;
  }
</style>
