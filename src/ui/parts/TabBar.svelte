<script lang="ts">
  // The tab bar: four tabs, the one shown marked as the page (Sets under Settings, Drills and Speak under Learn); empty while a
  // run fills the screen or the app has not started. A floating pill (DESIGN 22.4): the page's tab has its icon in a
  // peach disc that rises above the bar, ringed with the bar's colour. It sits `--tabbar-bottom` above the screen's
  // bottom edge, inside the home indicator's safe area.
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
    tab === k ||
    (k === "settings" && (tab === "sets" || tab === "ailog")) ||
    (k === "learn" && (tab === "drills" || tab === "speak"));
</script>

<nav class="tabbar" id="tabbar">
  {#if show}{#each TABS as k (k)}<button
        type="button"
        data-act="go"
        data-tab={k}
        aria-current={current(k) ? "page" : undefined}
        onclick={() => {
          goTab(app, k);
          dropFocus(); // the tab bar is drawn anew
        }}
      >
        <span class="ti"><Icon name={k} /></span><span class="tl">{t(`tab.${k}`)}</span>
      </button>{/each}{/if}
</nav>

<style>
  .tabbar {
    position: fixed;
    left: var(--gutter-l);
    right: var(--gutter-r);
    bottom: var(--tabbar-bottom);
    z-index: 20;
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    height: 64px;
    border-radius: 32px;
    background: var(--surface);
    box-shadow: var(--shadow);
  }
  .tabbar:empty {
    display: none;
  }
  .tabbar button {
    position: relative;
    height: 64px;
    min-width: 0;
    padding: 0 2px 10px;
    border: 0;
    border-radius: 32px;
    background: none;
    color: var(--muted);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: flex-end;
    gap: 2px;
    font: 700 11px/1.3 var(--round);
  }
  .tl {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .ti {
    display: grid;
    place-items: center;
  }
  .ti :global(svg) {
    width: 22px;
    height: 22px;
    stroke-width: 2;
  }
  .tabbar button[aria-current="page"] {
    color: var(--ink);
    font-weight: 800;
  }
  .tabbar button[aria-current="page"] .ti {
    position: absolute;
    top: -26px;
    left: 50%;
    width: 64px;
    height: 64px;
    margin-left: -32px;
    border-radius: 50%;
    border: 6px solid var(--surface);
    background: var(--peach);
    color: var(--peach-ink);
  }
  .tabbar button[aria-current="page"] .ti :global(svg) {
    width: 24px;
    height: 24px;
    stroke-width: 2.2;
  }
  @media (min-width: 560px) {
    .tabbar {
      left: 50%;
      right: auto;
      width: 480px;
      margin-left: -240px;
    }
  }
</style>
