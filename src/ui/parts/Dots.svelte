<script lang="ts">
  // Six dots, one per level: filled (peach) up to the main level the word is at, all of them sage once it is learned;
  // the empty ones a step darker than surface 2 (DESIGN 22.2). A row of the word list; `big` on the word's card.
  import type { Dots } from "../../app/words.ts";
  import { LEVEL_BUCKETS } from "../../domain/engine.ts";

  interface Props {
    dots: Dots;
    big?: boolean;
  }

  let { dots, big = false }: Props = $props();
</script>

<span class="dots{dots.done ? ' done' : ''}{big ? ' big' : ''}" aria-hidden="true">
  {#each { length: LEVEL_BUCKETS }, i (i)}<i class={i < dots.filled ? "on" : ""}></i>{/each}
</span>

<style>
  .dots {
    display: inline-flex;
    gap: 3px;
    align-items: center;
    vertical-align: middle;
  }
  .dots i {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--dash);
  }
  .dots.big {
    gap: var(--gap-xs);
  }
  .dots.big i {
    width: 14px;
    height: 14px;
  }
  .dots i.on {
    background: var(--peach);
  }
  .dots.done i {
    background: var(--ok);
  }
</style>
