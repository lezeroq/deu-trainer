<script lang="ts" module>
  // Where a back pill goes: its `data-act` (and `data-tab`) hooks and its command.
  export interface Back {
    act: string;
    tab?: string;
    go: () => void;
  }
</script>

<script lang="ts">
  // A screen's header (DESIGN 22.4): a band in the header colour that ends in a wave and scrolls with the page. The
  // wave header (the tab screens, Sets, Drills): the title (h1.tb-title), and under it what `children` draws (home's
  // pills of today). With `back`, a back pill above the title. The sub-screen header (`sub`, a word's page): the back
  // pill, the title big (the word, `lang` "de"), the `gloss`, the `chips`, and with `speak` the round speak disc on the
  // band's right edge. `head` draws the title and what goes under it instead of `title` and `gloss` (the word's page:
  // the word with its article and marker, its plural, its gloss).
  import type { Snippet } from "svelte";
  import { t } from "../i18n.svelte.ts";
  import Icon from "./Icon.svelte";
  import SpeakButton from "./SpeakButton.svelte";

  interface Props {
    title?: string;
    lang?: string;
    sub?: boolean;
    back?: Back;
    gloss?: string;
    speak?: string | null;
    head?: Snippet;
    chips?: Snippet;
    children?: Snippet;
  }

  let { title = "", lang, sub = false, back, gloss, speak = null, head, chips, children }: Props = $props();
</script>

<header class="screen-head" class:sub class:backed={!!back} class:spoken={sub && !!speak}>
  <div class="band">
    {#if back}<button type="button" class="back" data-act={back.act} data-tab={back.tab} onclick={back.go}>
        <span class="back-pill"><Icon name="left" /><span>{t("back")}</span></span>
      </button>{/if}
    <div class="sh-title">
      {#if head}{@render head()}{:else}<h1 class="tb-title" {lang}>{title}</h1>
        {#if gloss}<p class="sh-gloss">{gloss}</p>{/if}{/if}
    </div>
    {#if chips}<div class="sh-chips">{@render chips()}</div>{/if}
    {#if children}{@render children()}{/if}
  </div>
  <svg class="wave" viewBox="0 0 390 40" preserveAspectRatio="none" aria-hidden="true">
    <path d="M0 0H390V10C320 44 250 0 180 20C110 40 50 6 0 28Z" />
  </svg>
  {#if sub && speak}<div class="sh-disc"><SpeakButton text={speak} /></div>{/if}
</header>

<style>
  /* the band spans the view, its gutters included; what follows starts 10 px up into the wave */
  .screen-head {
    position: relative;
    margin: 0 calc(-1 * var(--gutter-r)) calc(-1 * var(--gap-2xl) - 10px) calc(-1 * var(--gutter-l));
    color: var(--header-ink);
  }
  .band {
    display: flex;
    flex-direction: column;
    gap: var(--gap-xl);
    padding: calc(env(safe-area-inset-top) + 28px) max(20px, env(safe-area-inset-right)) 6px
      max(20px, env(safe-area-inset-left));
    background: var(--header);
  }
  .backed .band {
    padding-top: calc(env(safe-area-inset-top) + 10px);
    gap: var(--gap-l);
  }
  .wave {
    display: block;
    width: 100%;
    height: 40px;
    fill: var(--header);
  }
  .sh-title {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .tb-title {
    margin: 0;
    font: 800 32px/1.15 var(--round);
    letter-spacing: -0.5px;
    overflow-wrap: anywhere;
  }
  .sub .tb-title {
    font-size: 44px;
    line-height: 1.1;
    letter-spacing: -1px;
  }
  .spoken .sh-title {
    padding-right: 96px;
  }
  .sh-gloss {
    margin: 0;
    font: 700 20px/1.3 var(--round);
    overflow-wrap: anywhere;
  }
  .sh-chips {
    display: flex;
    flex-wrap: wrap;
    gap: var(--gap-m);
  }
  .sh-chips :global(.chip) {
    background: var(--header-chip);
    color: var(--header-ink);
  }
  /* the back pill: 36 px to see, 48 px to tap */
  .back {
    align-self: flex-start;
    display: inline-flex;
    align-items: center;
    min-height: 48px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--header-ink);
  }
  .back-pill {
    display: inline-flex;
    align-items: center;
    gap: var(--gap-xs);
    height: 36px;
    padding: 0 14px 0 8px;
    border-radius: var(--radius-pill);
    background: var(--back-pill);
    font: 800 14px/1 var(--round);
  }
  .back-pill :global(svg) {
    width: 18px;
    height: 18px;
    stroke-width: 2.6;
  }
  /* the speak disc: sage, ringed with the band's colour, on its right edge */
  .sh-disc {
    position: absolute;
    top: calc(env(safe-area-inset-top) + 66px);
    right: max(20px, env(safe-area-inset-right));
  }
  .sh-disc :global(.icon-btn) {
    width: 84px;
    height: 84px;
    border: 6px solid var(--header);
    background: var(--accent);
    color: var(--accent-ink);
  }
  .sh-disc :global(.icon-btn svg) {
    width: 30px;
    height: 30px;
    stroke-width: 2.2;
  }
  @media (min-width: 700px) {
    .tb-title {
      font-size: 34px;
    }
  }
</style>
