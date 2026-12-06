<script lang="ts">
  // The tab bar (app.js's tabbarHTML): four tabs, the one shown marked as the page (Sets under Settings, Drills
  // under Learn); empty while a run fills the screen or the app has not started.
  import type { Tab } from "../../app/context.ts";
  import { dropFocus } from "../actions/focus.ts";
  import { goTab } from "../actions/nav.ts";
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";
  import Icon from "./Icon.svelte";

  interface Props {
    tab: Tab;
    show: boolean;
  }

  let { tab, show }: Props = $props();
  const { app } = useUi();
  const TABS = ["learn", "words", "stats", "settings"] as const;
  const current = (k: (typeof TABS)[number]): boolean =>
    tab === k || (k === "settings" && tab === "sets") || (k === "learn" && tab === "drills");
</script>

<nav class="tabbar" id="tabbar">
  {#if show}{#each TABS as k (k)}<button
        type="button"
        data-act="go"
        data-tab={k}
        aria-current={current(k) ? "page" : undefined}
        onclick={() => {
          goTab(app, k);
          dropFocus(); // app.js drew the tab bar anew
        }}
      >
        <Icon name={k} /><span>{t(`tab.${k}`)}</span>
      </button>{/each}{/if}
</nav>

<style>
  .tabbar {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 20;
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    padding: 0 env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
    background: color-mix(in srgb, var(--bg) 88%, transparent);
    -webkit-backdrop-filter: saturate(180%) blur(18px);
    backdrop-filter: saturate(180%) blur(18px);
    border-top: 0.5px solid var(--line);
  }
  .tabbar:empty {
    display: none;
  }
  .tabbar button {
    height: var(--tabbar);
    min-width: 0;
    border: 0;
    background: none;
    color: var(--muted);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    font-size: 10.5px;
    font-weight: 600;
  }
  .tabbar button span {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .tabbar button :global(svg) {
    width: 26px;
    height: 26px;
  }
  .tabbar button[aria-current="page"] {
    color: var(--accent);
  }
</style>
