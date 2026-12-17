<script lang="ts">
  // German text of the AI on a speaking card (DESIGN 23.3): every word tappable, opening the same sheet as a word of an
  // example (DESIGN 11.4); a word that matches no word of the loaded sets looks plain, unless `gl` (the AI's meanings of
  // the text's words, DESIGN 23.8) has it. Drawn as text, never as HTML.
  import type { At } from "../../app/peek.ts";
  import * as F from "../../domain/forms.ts";
  import type { Gloss } from "../../domain/speak.ts";
  import { useUi } from "../context.ts";

  interface Props {
    text: string;
    cls?: string;
    gl?: Gloss | undefined;
  }

  let { text, cls = "", gl }: Props = $props();
  const { app } = useUi();
  const tokens = $derived(F.sentenceTokens(text));
  const at = (start: boolean): At => ({ start, mark: false, own: null, gl });
  // Enter and Space on a tappable word do its tap
  function onKey(e: KeyboardEvent, word: string, start: boolean): void {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    app.peek.open(word, at(start));
  }
</script>

<span class={cls} lang="de">
  {#each tokens as x, i (i)}{#if "word" in x}<span
        class="tw{app.peek.knows(x.word, at(x.start)) ? '' : ' none'}"
        role="button"
        tabindex="0"
        data-act="tap"
        data-t={x.word}
        onclick={() => app.peek.open(x.word, at(x.start))}
        onkeydown={(e) => onKey(e, x.word, x.start)}
      >
        {x.word}
      </span>{:else}{x.text}{/if}{/each}
</span>

<style>
  .tw {
    cursor: pointer;
    border-radius: 4px;
    text-decoration: underline dotted color-mix(in srgb, currentColor 40%, transparent);
    text-decoration-thickness: 1.5px;
    text-underline-offset: 0.22em;
  }
  .tw.none {
    text-decoration: none;
  }
  .tw:active {
    background: var(--accent-soft);
  }
</style>
