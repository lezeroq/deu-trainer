<script lang="ts">
  // Level 5: a sentence with the word missing, the gloss as a hint, the typed answer. Once answered the gap shows the
  // word. Its bulb is the switch of the translation (DESIGN 18).
  import type { At } from "../../app/peek.ts";
  import type { RunView } from "../../app/run.ts";
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";
  import AnswerField from "../parts/AnswerField.svelte";
  import ArticlePicker from "../parts/ArticlePicker.svelte";
  import Example from "../parts/Example.svelte";

  interface Props {
    view: RunView;
  }

  let { view }: Props = $props();
  const { app } = useUi();
  // a word of the sentence looks tappable when it is a word of the loaded sets; it reads the view, so the sentence
  // asks again at every view (a set loaded, switched)
  const knows = (word: string, at: At): boolean => {
    void view;
    return app.peek.knows(word, at);
  };
</script>

{#snippet gap(mark: string)}<span class="gap">
    {#if view.fb}{mark}{:else}&nbsp;{/if}
  </span>{/snippet}
{#if view.ex?.screen === "5"}<div class="prompt">
    <p class="ex-title">{t("ex.gap")}</p>
    <Example
      wordId={view.ex.word.id}
      sentence={view.ex.sentence}
      cls="sentence"
      hints={view.hints}
      {knows}
      {gap}
      switch
    />
    <p class="hint">{t("ex.hint", { gloss: view.ex.word.ru })}</p>
  </div>
  <ArticlePicker {view} />
  <AnswerField {view} submit={(text) => app.run.submitTyped(text)} />{/if}

<style>
  .hint {
    margin: 0;
    color: var(--muted);
    font-size: 15.5px;
  }
</style>
