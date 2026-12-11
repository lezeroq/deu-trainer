<script lang="ts">
  // The feedback sheet after an answer from the view's Sheet: right or wrong, what was given against the right answer,
  // the word (a sentence card answered right with typos: its words with a typo marked and what was typed under it), its
  // table of forms, its sentence, the notes, and "next", which stays at the bottom of a tall sheet; after a wrong
  // answer in learn that makes three wrong of the card's last seven, "Put off for an hour" beside it (DESIGN 17). A
  // past card: its head line, its gloss and its infinitive (DESIGN 16.4).
  import type { At } from "../../app/peek.ts";
  import type { RunView } from "../../app/run.ts";
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";
  import { sheetHeadText, sheetNoteText, textAround } from "../text.ts";
  import Example from "./Example.svelte";
  import FormsTable from "./FormsTable.svelte";
  import PresentOf from "./PresentOf.svelte";
  import Icon from "./Icon.svelte";
  import WordHead from "./WordHead.svelte";

  interface Props {
    view: RunView;
  }

  let { view }: Props = $props();
  const { app } = useUi();
  const shell = app.shell.state;
  // a word of the sentence looks tappable when it is a word of the loaded sets; it reads the view, so the sentence
  // asks again at every view (a set loaded, switched)
  const knows = (word: string, at: At): boolean => {
    void view;
    return app.peek.knows(word, at);
  };
</script>

{#if view.sheet && view.ex}<div class="sheet fbsheet {view.sheet.tone}" role="dialog" aria-live="polite">
    <p class="fb {view.sheet.tone}">
      <span class="fb-ic">
        {#if view.sheet.tone === "good"}<Icon name="check" />{:else}<Icon name="cross" />{/if}
      </span><b>
        {sheetHeadText(view.sheet.head)}
      </b>
    </p>
    <div class="fb-body">
      {#if view.sheet.compare}<dl class="compare">
          <dt>{t("fb.yours")}</dt>
          <dd class="yours" lang={view.sheet.compare.lang}>{view.sheet.compare.given}</dd>
          <dt>{t("fb.correct")}</dt>
          <dd class="right" lang={view.sheet.compare.lang}>{view.sheet.compare.right}</dd>
        </dl>{/if}
      <div class="fb-word">
        <WordHead word={view.ex.word} big={false} voice={$shell.voice} marks={view.sheet.typos?.words} />
        {#if view.sheet.typos}<p class="typed-as">
            <span>{t("fb.yours")}</span>
            <span lang="de">{view.sheet.typos.given}</span>
          </p>{/if}
        <p class="gloss small">{view.ex.word.ru}</p>
        <PresentOf word={view.ex.word} />
      </div>
      {#if view.sheet.table?.kind === "slot"}<FormsTable
          word={view.ex.word}
          need={view.sheet.table.need}
          perf={view.sheet.table.perf}
        />{:else if view.sheet.table?.kind === "results"}<FormsTable
          word={view.ex.word}
          results={view.sheet.table.results}
        />{/if}
      {#if view.sheet.sentence}<div class="fb-ex">
          <Example wordId={view.ex.word.id} sentence={view.sheet.sentence} cls="example" hints={view.hints} {knows} />
        </div>{/if}
      {#each view.sheet.notes as n, i (i)}<p class="fb-note" class:warn={n.code === "fb.article"}>
          {#if n.code === "fb.article"}{@const [pre, post] = textAround(n.code, "word")}{pre}<span lang="de">
              {n.word}
            </span>{post}{:else}{sheetNoteText(n)}{/if}
        </p>{/each}
      {#if view.canSnooze}<div class="fb-btns">
          <button type="button" class="btn" data-act="snooze" onclick={() => app.run.snooze()}>{t("snooze")}</button>
          {@render nextButton()}
        </div>{:else}{@render nextButton()}{/if}
    </div>
  </div>{/if}

{#snippet nextButton()}<button
    type="button"
    class="btn primary wide"
    id="fb-next"
    data-act="next"
    onclick={() => app.run.next()}
  >
    {t("next")}
  </button>{/snippet}

<style>
  /* DESIGN 22.4: a surface sheet with the soft shadow, its verdict a folder tab on its top-left edge with the round
     check or cross. The sheet itself does not scroll (the tab stands out of it); its body does */
  .sheet.fbsheet {
    --sheet-shadow: rgb(120 70 50 / 14%);
    overflow: visible;
    max-height: none;
    padding: 0;
    gap: 0;
    background: none;
    border: 0;
    border-radius: 0;
    box-shadow: none;
    filter: drop-shadow(0 -6px 18px var(--sheet-shadow));
  }
  :global(:root[data-theme="dark"]) .sheet.fbsheet {
    --sheet-shadow: rgb(0 0 0 / 45%);
  }
  @media (prefers-color-scheme: dark) {
    :global(:root:not([data-theme="light"])) .sheet.fbsheet {
      --sheet-shadow: rgb(0 0 0 / 45%);
    }
  }
  .fb {
    position: absolute;
    left: var(--gutter-l);
    bottom: calc(100% - 1px);
    display: flex;
    gap: var(--gap-m);
    align-items: center;
    max-width: calc(100% - 2 * var(--gutter-l));
    min-height: 44px;
    margin: 0;
    padding: 6px 18px 4px 12px;
    border-radius: 20px 20px 0 0;
    background: var(--surface);
    font: 800 var(--text-l) / 1.2 var(--round);
  }
  .fb-ic {
    flex: none;
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border-radius: 50%;
  }
  .fb-ic :global(svg) {
    width: 16px;
    height: 16px;
    stroke-width: 3.2;
  }
  .fb.good {
    color: var(--ok);
  }
  .fb.good .fb-ic {
    background: var(--ok-soft);
  }
  .fb.bad {
    color: var(--bad);
  }
  .fb.bad .fb-ic {
    background: var(--bad-soft);
  }
  .fb-body {
    --btn-bg: var(--surface-2);
    display: flex;
    flex-direction: column;
    gap: var(--gap-xl);
    max-height: calc(82vh - 44px);
    max-height: calc(82dvh - 44px);
    overflow-y: auto;
    padding: 16px var(--gutter-r) calc(env(safe-area-inset-bottom) + 16px) var(--gutter-l);
    background: var(--surface);
    border-radius: 0 32px 0 0;
  }
  /* the word big, its gloss under it */
  .fb-word {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .fb-word :global(.whead .wde) {
    font-size: 28px;
    font-weight: 800;
  }
  .fb-word :global(.whead .wde.len-l) {
    font-size: 24px;
  }
  .fb-word :global(.whead .wde.len-xl) {
    font-size: 21px;
  }
  .fb-word .gloss.small {
    font-size: var(--text-m);
  }
  /* the sentence in a page-coloured box, the word in it green */
  .fb-ex {
    padding: 12px 16px;
    border-radius: 20px;
    background: var(--bg);
  }
  .fb-ex :global(.example) {
    font-size: var(--text-body);
  }
  .fb-ex :global(.example b) {
    color: var(--ok);
  }
  /* a tall sheet scrolls inside; "next" (with "put off" beside it) stays at its bottom */
  .fb-body > #fb-next,
  .fb-btns {
    position: sticky;
    bottom: 0;
    flex: none;
    margin-top: 4px;
    box-shadow: 0 0 0 6px var(--surface);
  }
  .fb-btns {
    display: flex;
    gap: var(--gap-m);
    background: var(--surface);
  }
  #fb-next,
  .fb-btns > .btn {
    min-height: 58px;
    font: 800 var(--text-l) / 1.2 var(--round);
  }
  /* "put off" as wide as its words (it wraps only on a narrow screen), "next" takes the rest */
  .fb-btns > .btn {
    flex: 0 1 auto;
  }
  .fb-btns > #fb-next {
    flex: 1 1 0;
    min-width: 0;
  }
  .compare {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: baseline;
    gap: 4px 14px;
    margin: 0;
    padding: 12px 16px;
    border-radius: 20px;
    background: var(--bg);
    font-size: var(--text-m);
  }
  .compare dt {
    color: var(--muted);
  }
  .compare dd {
    margin: 0;
    font: 800 var(--text-l) / 1.3 var(--round);
    overflow-wrap: anywhere;
  }
  .compare dd.yours {
    color: var(--bad);
    text-decoration: line-through;
    text-decoration-thickness: 2px;
  }
  .compare dd.right {
    color: var(--ok);
  }
  .typed-as {
    display: flex;
    flex-wrap: wrap;
    gap: 0 var(--gap-m);
    margin: 0;
    font-size: var(--text-m);
    overflow-wrap: anywhere;
  }
  .typed-as span:first-child {
    color: var(--muted);
  }
</style>
