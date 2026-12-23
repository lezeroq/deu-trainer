<script lang="ts">
  // The shell: #view with the screen of the state (each screen draws its own header, DESIGN 22.4), the tab bar, the
  // toast, the update banner, the first-start window in #modal and #peek. main.ts mounts it into <body>, before
  // index.html's <noscript>.
  import { onDestroy, onMount } from "svelte";
  import type { App } from "../app/app.ts";
  import type { ShellView } from "../app/shell.ts";
  import { dropFocus } from "./actions/focus.ts";
  import { applyKey, keyCommand } from "./actions/keys.ts";
  import type { KeyTarget } from "./actions/keys.ts";
  import { showTab, toTop } from "./actions/nav.ts";
  import { watchTopColour } from "./actions/topColour.ts";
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
  import Speak from "./screens/Speak.svelte";
  import AiLog from "./screens/AiLog.svelte";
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

  // The colour at the top of the screen: the header's while a band is at the top, else the page's; asked again after
  // every change (a screen drawn, the theme), at the next frame.
  const topColour = watchTopColour();
  onDestroy(topColour.stop);

  // The language, the page's title and the theme, before any view computes: the shell's view is subscribed first, and
  // the hub calls its subscribers first at every change.
  const offDocument = app.shell.state.subscribe((v: ShellView) => {
    setLanguage(v.lang);
    document.documentElement.lang = String(v.lang);
    document.title = t("app.title");
    const root = document.documentElement;
    if (v.theme === "light" || v.theme === "dark") root.dataset.theme = v.theme;
    else delete root.dataset.theme;
    topColour.update();
  });
  onDestroy(offDocument);

  const shell = app.shell.state;
  const run = app.run.state;
  const peek = app.peek.state;

  const ready = $derived($shell.status === "ready");
  const bars = $derived(ready && !$shell.focus);
  const banner = $derived($shell.update && !$shell.focus); // a run fills the screen: the banner waits (DESIGN 19)
  const welcome = $derived($shell.welcome && !$shell.focus ? $shell.welcome : null);

  // A run fills the screen: no bars, the view's own spacing.
  $effect(() => {
    document.body.classList.toggle("focus", $shell.focus);
  });

  // The page goes to its top when another screen, exercise or the done screen shows.
  const screen = $derived(`${$shell.tab} ${$shell.focus} ${$run?.seq ?? ""} ${$run?.done ?? ""}`);
  $effect(() => {
    if (screen) scrollTo(0, 0);
  });

  // What a key was pressed on (the keyboard map, actions/keys.ts): a button, or a tappable word of a sentence, which
  // acts as one; a field.
  const targetOf = (el: EventTarget | null): KeyTarget =>
    !(el instanceof Element)
      ? "other"
      : el.matches('button, [role="button"]')
        ? "button"
        : el.matches("input, textarea")
          ? "input"
          : "other";
  // a key through the keyboard map; held down it acts once, its repeats do nothing (DESIGN 5): Enter's do not click the
  // focused button again on any screen, nor submit the answer's form in a run, whose field keeps the focus from "check"
  // to "next"; in a field outside a run they are the browser's (new lines in the speaking card's)
  function keydown(e: KeyboardEvent): void {
    if (e.repeat) {
      if (e.key === "Enter" && ($run || targetOf(e.target) === "button")) e.preventDefault();
      return;
    }
    const press = { key: e.key, meta: e.metaKey, ctrl: e.ctrlKey, alt: e.altKey, target: targetOf(e.target) };
    const hit = keyCommand(press, $run, $peek !== null);
    if (!hit) return;
    if (hit.prevent) e.preventDefault();
    const before = $run;
    applyKey(hit.cmd, app.run, app.peek);
    // the screen is drawn anew after each of these (a key that tapped a button: its click), unless the command
    // did nothing (a letter with no blank left); closing the peek redraws only the peek
    if (hit.cmd.kind !== "peekClose" && $run !== before) dropFocus();
  }

  onMount(() => {
    const interacted = (): void => app.time.interacted();
    const visibility = (): void => {
      const visible = document.visibilityState === "visible";
      app.shell.visibility(visible);
      if (visible && !$run) dropFocus(); // the screen is drawn again, outside a run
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
  <UpdateBanner show={banner} />
  <main id="view" class="view" style:--inset-top={banner ? "0px" : null}>
    {#if $shell.status === "loading"}<p class="loading">{t("loading")}</p>{:else if $shell.status === "failed"}<p
        class="empty"
      >
        {t("error.load")}
      </p>{:else if $run}<Exercise />{:else if $shell.tab === "learn"}<Home />{:else if $shell.tab === "drills"}<Drills
      />{:else if $shell.tab === "words"}<Words />{:else if $shell.tab === "stats"}<Stats
      />{:else if $shell.tab === "settings"}<Settings />{:else if $shell.tab === "speak"}<Speak
      />{:else if $shell.tab === "sets"}<Sets />{:else if $shell.tab === "ailog"}<AiLog />{/if}
  </main>
  <TabBar tab={$shell.tab} show={bars} />
</div>
<Toast toast={$shell.toast} />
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
  .view {
    flex: 1;
    width: 100%;
    max-width: 680px;
    margin: 0 auto;
    padding: 0 var(--gutter-r) calc(var(--tabbar) + 16px) var(--gutter-l);
    display: flex;
    flex-direction: column;
    gap: var(--gap-2xl);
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
