<script lang="ts">
  // A past card's infinitive with its translation, under its head line and gloss (DESIGN 16.2, 16.4): "kommen —
  // приходить / приезжать", from the present card as the catalog found it (shown also when that card's group or set
  // is off). With `open` (the word page) it is a link row to the present card's page, as the present card's row to its
  // past card is.
  import type { Word } from "../../domain/types.ts";
  import Icon from "./Icon.svelte";

  interface Props {
    word: Word;
    open?: ((id: string) => void) | null;
  }

  let { word, open = null }: Props = $props();
</script>

{#if word.of}{#if open}<button
      type="button"
      class="linked present-of"
      data-act="open-linked"
      data-id={word.of.id}
      onclick={() => word.of && open(word.of.id)}
    >
      <span class="lk-text"><span class="inf" lang="de">{word.of.w}</span> — <span>{word.of.ru}</span></span>
      <span class="lk-go"><Icon name="right" /></span>
    </button>{:else}<p class="present-of">
      <span class="inf" lang="de">{word.of.w}</span> — <span>{word.of.ru}</span>
    </p>{/if}{/if}

<style>
  .present-of {
    margin: 0;
    color: var(--muted);
    font-size: 15.5px;
    overflow-wrap: anywhere;
  }
  .present-of .inf {
    font-weight: 700;
  }
  p.present-of .inf {
    color: var(--ink);
  }
  .linked.present-of {
    color: var(--muted);
  }
  .linked.present-of .inf {
    color: var(--ink);
    font: 800 17px/1.3 var(--round);
  }
</style>
