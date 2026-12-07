<script lang="ts">
  // Level 0 (app.js's viewExercise, "0"): the word's card with its plural, its gloss, its table of forms and its
  // first marked sentence. A past card (DESIGN 16.2): its head line, its gloss, its infinitive with the present
  // card's gloss, its Präteritum table and one sentence of each tense.
  import type { At } from "../../app/peek.ts";
  import type { RunView } from "../../app/run.ts";
  import { useUi } from "../context.ts";
  import Example from "../parts/Example.svelte";
  import FormsTable, { tableOf } from "../parts/FormsTable.svelte";
  import PresentOf from "../parts/PresentOf.svelte";
  import WordHead from "../parts/WordHead.svelte";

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

{#if view.ex?.screen === "0"}<section class="card wcard">
    <WordHead word={view.ex.word} reg voice={$shell.voice} />
    <p class="gloss">{view.ex.word.ru}</p>
    <PresentOf word={view.ex.word} />
    {#if tableOf(view.ex.word)}<FormsTable word={view.ex.word} only={tableOf(view.ex.word)?.only} />{/if}
    {#if view.card}<Example
        wordId={view.ex.word.id}
        sentence={view.card}
        cls="example"
        hints={view.hints}
        {knows}
      />{/if}
    {#if view.cardPerf}<Example
        wordId={view.ex.word.id}
        sentence={view.cardPerf}
        cls="example"
        hints={view.hints}
        {knows}
      />{/if}
  </section>{/if}
