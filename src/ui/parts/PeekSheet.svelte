<script lang="ts">
  // The card of a word tapped in an example (app.js's renderPeek and peekWordHTML, DESIGN 11.4): over a backdrop,
  // the token tapped, its first word with its gloss, table of forms, set and group, then the other words with that
  // form. It takes the focus when it opens; when it closes, the answer field gets it back (Decision 9). The backdrop
  // and the close button close it, Escape too (the keyboard map).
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
  {#if peek.words[0]}{@render word(peek.words[0])}{/if}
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
  .sheet.peek {
    z-index: 41;
    border-top-color: var(--accent);
    gap: var(--gap-m);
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
    font: 600 15px/1.3 var(--round);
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
    padding-top: 10px;
    border-top: 0.5px solid var(--line);
  }
  .peek-word .note {
    margin: 0;
  }
  .peek-sub {
    margin: 8px 0 0;
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--muted);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  @keyframes fade {
    from {
      opacity: 0;
    }
  }
</style>
