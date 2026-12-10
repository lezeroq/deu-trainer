<script lang="ts">
  // The feedback sheet after an answer (app.js's feedbackHTML and sittingFeedbackHTML) from the view's Sheet: right
  // or wrong, what was given against the right answer, the word (a sentence card answered right with typos: its words
  // with a typo marked and what was typed under it), its table of forms, its sentence, the notes, and "next", which
  // stays at the bottom of a tall sheet; after a wrong answer in learn that makes three wrong of the card's last seven,
  // "Put off for an hour" beside it (DESIGN 17). A past card: its head line, its gloss and its infinitive (DESIGN 16.4).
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

{#if view.sheet && view.ex}<div class="sheet {view.sheet.tone}" role="dialog" aria-live="polite">
    <p class="fb {view.sheet.tone}">
      {#if view.sheet.tone === "good"}<Icon name="check" />{:else}<Icon name="cross" />{/if}<b>
        {sheetHeadText(view.sheet.head)}
      </b>
    </p>
    {#if view.sheet.compare}<dl class="compare">
        <dt>{t("fb.yours")}</dt>
        <dd class="yours" lang={view.sheet.compare.lang}>{view.sheet.compare.given}</dd>
        <dt>{t("fb.correct")}</dt>
        <dd lang={view.sheet.compare.lang}>{view.sheet.compare.right}</dd>
      </dl>{/if}
    <WordHead word={view.ex.word} big={false} voice={$shell.voice} marks={view.sheet.typos?.words} />
    {#if view.sheet.typos}<p class="typed-as">
        <span>{t("fb.yours")}</span>
        <span lang="de">{view.sheet.typos.given}</span>
      </p>{/if}
    <p class="gloss small">{view.ex.word.ru}</p>
    <PresentOf word={view.ex.word} />
    {#if view.sheet.table?.kind === "slot"}<FormsTable
        word={view.ex.word}
        need={view.sheet.table.need}
        perf={view.sheet.table.perf}
      />{:else if view.sheet.table?.kind === "results"}<FormsTable
        word={view.ex.word}
        results={view.sheet.table.results}
      />{/if}
    {#if view.sheet.sentence}<Example
        wordId={view.ex.word.id}
        sentence={view.sheet.sentence}
        cls="example"
        hints={view.hints}
        {knows}
      />{/if}
    {#each view.sheet.notes as n, i (i)}<p class="fb-note" class:warn={n.code === "fb.article"}>
        {#if n.code === "fb.article"}{@const [pre, post] = textAround(n.code, "word")}{pre}<span lang="de">
            {n.word}
          </span>{post}{:else}{sheetNoteText(n)}{/if}
      </p>{/each}
    {#if view.canSnooze}<div class="fb-btns">
        <button type="button" class="btn" data-act="snooze" onclick={() => app.run.snooze()}>{t("snooze")}</button>
        {@render nextButton()}
      </div>{:else}{@render nextButton()}{/if}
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
  /* a tall sheet scrolls inside; "next" (with "put off" beside it) stays at its bottom */
  .sheet > #fb-next,
  .fb-btns {
    position: sticky;
    bottom: 0;
    flex: none;
    box-shadow: 0 0 0 6px var(--surface);
  }
  .fb-btns {
    display: flex;
    gap: var(--gap-m);
    background: var(--surface);
  }
  /* "put off" as wide as its words (it wraps only on a narrow screen), "next" takes the rest */
  .fb-btns > .btn {
    flex: 0 1 auto;
  }
  .fb-btns > #fb-next {
    flex: 1 1 0;
    min-width: 0;
  }
  .sheet.bad {
    border-top-color: var(--bad);
  }
  .fb {
    display: flex;
    gap: var(--gap-m);
    align-items: center;
    margin: 0;
    font: 700 21px/1.2 var(--round);
  }
  .fb :global(svg) {
    width: 26px;
    height: 26px;
    stroke-width: 2.6;
  }
  .fb.good {
    color: var(--ok);
  }
  .fb.bad {
    color: var(--bad);
  }
  .compare {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 2px 12px;
    margin: 0;
    padding: 10px 12px;
    border-radius: var(--radius-s);
    background: var(--surface-2);
    font-size: var(--text-m);
  }
  .compare dt {
    color: var(--muted);
  }
  .compare dd {
    margin: 0;
    font-weight: 700;
    overflow-wrap: anywhere;
  }
  .typed-as {
    display: flex;
    flex-wrap: wrap;
    gap: 0 var(--gap-m);
    margin: -4px 0 0;
    font-size: var(--text-m);
    overflow-wrap: anywhere;
  }
  .typed-as span:first-child {
    color: var(--muted);
  }
  .compare dd.yours {
    color: var(--bad);
    text-decoration: line-through;
    text-decoration-thickness: 1.5px;
  }
</style>
