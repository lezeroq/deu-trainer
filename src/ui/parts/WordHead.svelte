<script lang="ts">
  // The headline of a word: the word with its article and its speak button, the plural, the feminine form. `big` on the
  // card; `reg` adds a regular or vowel-change verb's quiet marker (card, word page, word sheet), no part of what is
  // spoken or typed. `marks`: a sentence card's words typed with a typo, marked (the feedback sheet, DESIGN 15.3;
  // indexes of exercises.sentenceWords). A past card's head is its Präteritum and its Perfekt of er (DESIGN 16.4), each
  // kept whole on a line: "kam ·" "ist gekommen". `heading`: the word is the page's title (h1.tb-title), on the word
  // page's header band.
  import * as X from "../../domain/exercises.ts";
  import * as F from "../../domain/forms.ts";
  import type { Word } from "../../domain/types.ts";
  import { t } from "../i18n.svelte.ts";
  import { lenClass } from "../layout.ts";
  import { headParts, verbTag } from "../text.ts";
  import SpeakButton from "./SpeakButton.svelte";

  interface Props {
    word: Word;
    big?: boolean;
    reg?: boolean;
    voice: boolean;
    marks?: readonly number[] | null;
    heading?: boolean;
  }

  let { word, big = true, reg = false, voice, marks = null, heading = false }: Props = $props();
  // the marker after a regular or vowel-change verb, with `reg`
  const tag = (w: Word): string => (reg ? verbTag(w) : "");
</script>

<div class="whead{big ? ' big' : ''}">
  <div class="wline">
    <svelte:element
      this={heading ? "h1" : "span"}
      class="wde{lenClass(F.headOf(word))}{heading ? ' tb-title' : ''}"
      lang="de"
    >
      {#if F.isPast(word)}{#each headParts(F.pastHead(word)) as p, k (k)}{k ? " " : ""}<span class="wpart">
            {p}
          </span>{/each}{:else if marks}{#each X.sentenceParts(word.w) as p, k (k)}{k
            ? " "
            : ""}{p.pre}{#if marks.includes(p.i)}<mark class="typo">
              {p.word}
            </mark>{:else}{p.word}{/if}{p.post}{/each}{:else}{X.withArticle(word)}{tag(word)
          ? " "
          : ""}{#if tag(word)}<span class="wreg">{tag(word)}</span>{/if}{/if}
    </svelte:element>{#if voice}<SpeakButton text={F.headOf(word, ", ")} />{/if}
  </div>
  {#if X.pluralText(word)}<p class="wpl" lang="de">{t("plural")} {X.pluralText(word)}</p>{/if}
  {#if word.fem}<p class="wpl" lang="de">{word.fem}</p>{/if}
</div>

<style>
  .whead {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .wline {
    display: flex;
    align-items: center;
    gap: var(--gap-l);
    min-width: 0;
  }
  .wde {
    flex: 1;
    min-width: 0;
    font: 800 24px/1.15 var(--round);
    overflow-wrap: anywhere;
  }
  .whead.big .wde {
    font-size: 36px;
    letter-spacing: -0.01em;
  }
  .whead.big .wde.len-l {
    font-size: 28px;
  }
  .whead.big .wde.len-xl {
    font-size: 23px;
  }
  .wde.len-xl {
    font-size: 20px;
  }
  .wpl {
    margin: 0;
    color: var(--muted);
    font-size: 15.5px;
    overflow-wrap: anywhere;
  }
  .typo {
    padding: 0 2px;
    border-radius: 4px;
    background: var(--warn-soft);
    color: var(--warn);
    text-decoration: underline wavy;
    text-decoration-thickness: 1.5px;
    text-underline-offset: 4px;
  }
  .wreg {
    font-size: 0.5em;
    font-weight: 400;
    letter-spacing: 0;
    color: var(--muted);
    white-space: nowrap;
  }
</style>
