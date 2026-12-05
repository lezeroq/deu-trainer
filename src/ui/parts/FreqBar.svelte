<script lang="ts">
  // A word's frequency as a bar (app.js's freqBar): the built-in sets have a frequency, an added set may not, and
  // then there is no bar. `wide` on the word's card.
  import { t } from "../i18n.svelte.ts";

  interface Props {
    f: number | null | undefined;
    wide?: boolean;
  }

  let { f, wide = false }: Props = $props();
</script>

{#if f != null}<span class="freq{wide ? ' wide' : ''}" title={t("card.freq")}>
    <i style="width:{Math.round(f * 100)}%"></i>
  </span>{/if}

<style>
  .freq {
    display: block;
    width: 52px;
    height: 4px;
    border-radius: var(--radius-pill);
    background: var(--surface-2);
    overflow: hidden;
  }
  .freq.wide {
    width: 100%;
    max-width: 200px;
    margin-top: 8px;
  }
  .freq i {
    display: block;
    height: 100%;
    background: var(--accent);
  }
</style>
