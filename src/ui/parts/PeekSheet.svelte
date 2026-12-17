<script lang="ts">
  // The card of a word tapped in an example: over a backdrop, the token tapped, its first word with its gloss, table of
  // forms, set and group, then the other words with that form; a word of the AI's text in no loaded set, with the AI's
  // meaning of it (DESIGN 23.3). It takes the focus when it opens; when it closes, the
  // answer field gets it back (Decision 9). The backdrop and the close button close it, Escape too (the keyboard map).
  import { onMount } from "svelte";
  import { get } from "svelte/store";
  import type { PeekView } from "../../app/peek.ts";
  import { focusAnswer } from "../actions/focus.ts";
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";
  import { titleOf } from "../text.ts";
  import FormsTable, { tableOf } from "./FormsTable.svelte";
  import PresentOf from "./PresentOf.svelte";
  import Icon from "./Icon.svelte";
  import WordHead from "./WordHead.svelte";

  interface Props {
    peek: PeekView;
  }

  let { peek }: Props = $props();
  const { app } = useUi();
  const shell = app.shell.state;
  let sheet = $state<HTMLElement>();

  onMount(() => {
    sheet?.focus({ preventScroll: true });
    return () => focusAnswer(get(app.run.state), document);
  });

  // where a word is: its set, its group when the set has more than one
  const where = (e: PeekView["words"][number]): string =>
    [titleOf(e.set.title, e.set.id)].concat(e.group ? [titleOf(e.group.title, e.group.id)] : []).join(" · ");
</script>

{#snippet word(e: PeekView["words"][number])}<section class="peek-word" data-peek={e.word.id}>
    <WordHead word={e.word} big={false} reg voice={$shell.voice} />
    <p class="gloss small">{e.word.ru}</p>
    <PresentOf word={e.word} />
    {#if tableOf(e.word)}<FormsTable word={e.word} only={tableOf(e.word)?.only} />{/if}
    <p class="note">{where(e)}{e.off ? ` · ${t("peek.off")}` : ""}</p>
  </section>{/snippet}
<div class="peek-back" data-act="peek-close" aria-hidden="true" onclick={() => app.peek.close()}></div>
<div class="sheet peek" role="dialog" aria-modal="true" aria-label={t("peek.label")} tabindex="-1" bind:this={sheet}>
  <div class="peek-top">
    <span class="peek-t" lang="de">{peek.word}</span><button
      type="button"
      class="icon-btn"
      data-act="peek-close"
      aria-label={t("close")}
      onclick={() => app.peek.close()}
    >
      <Icon name="close" />
    </button>
  </div>
  {#if peek.words[0]}{@render word(peek.words[0])}{:else if peek.gloss}<section class="peek-word" data-peek="gloss">
      <span class="peek-de" lang="de">{peek.word}</span>
      <p class="gloss small" lang="ru">{peek.gloss}</p>
      <p class="note">{t("peek.gloss")}</p>
    </section>{/if}
  {#if peek.words.length > 1}<p class="peek-sub">{t("peek.others")}</p>
    {#each peek.words.slice(1) as e (e.word.id)}{@render word(e)}{/each}{/if}
</div>

<style>
  .peek-back {
    position: fixed;
    inset: 0;
    z-index: 40;
    background: rgb(0 0 0 / 35%);
    animation: fade 0.15s ease-out;
  }
  /* a surface sheet with the soft shadow of floating parts (DESIGN 22.4) */
  .sheet.peek {
    z-index: 41;
    gap: var(--gap-m);
    padding-top: 20px;
    border-top: 0;
    border-radius: var(--radius-card) var(--radius-card) 0 0;
    box-shadow: var(--shadow);
  }
  .sheet.peek:focus {
    outline: none;
  }
  .peek-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--gap-m);
    margin: -8px -8px -4px 0;
  }
  .peek-t {
    font: 700 15px/1.3 var(--round);
    color: var(--muted);
    overflow-wrap: anywhere;
  }
  .peek-word {
    display: flex;
    flex-direction: column;
    gap: var(--gap-s);
    min-width: 0;
  }
  .peek-word + .peek-word,
  .peek-sub + .peek-word {
    padding-top: 12px;
    border-top: 2px dashed var(--dash);
  }
  .peek-de {
    font: 800 24px/1.15 var(--round);
    overflow-wrap: anywhere;
  }
  .peek-word .note {
    margin: 0;
  }
  .peek-sub {
    margin: 8px 0 0;
    font: 800 var(--text-m) / 1.3 var(--round);
  }
  @keyframes fade {
    from {
      opacity: 0;
    }
  }
</style>
