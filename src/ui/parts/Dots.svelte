<script lang="ts">
  // Six dots, one per level (app.js's dotsHTML): filled up to the main level the word is at, all of them in the
  // learned colour once it is learned. A row of the word list and the word's card.
  import type { Dots } from "../../app/words.ts";
  import { LEVEL_BUCKETS } from "../../domain/engine.ts";

  interface Props {
    dots: Dots;
  }

  let { dots }: Props = $props();
</script>

<span class="dots{dots.done ? ' done' : ''}" aria-hidden="true">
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
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--fresh);
  }
  .dots i.on {
    background: var(--learning);
  }
  .dots.done i {
    background: var(--learned);
  }
</style>
