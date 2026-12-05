<script lang="ts">
  // Level 5a (app.js's viewExercise, "5a"): the gloss, the article where it is asked, the word typed from memory.
  import type { RunView } from "../../app/run.ts";
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";
  import { glossClass } from "../layout.ts";
  import AnswerField from "../parts/AnswerField.svelte";
  import ArticlePicker from "../parts/ArticlePicker.svelte";

  interface Props {
    view: RunView;
  }

  let { view }: Props = $props();
  const { app } = useUi();
</script>

{#if view.ex?.screen === "5a"}<p class="ex-title">{t("ex.recall")}</p>
  <p class="gloss{glossClass(view.ex.word.ru)}">{view.ex.word.ru}</p>
  <ArticlePicker {view} />
  <AnswerField {view} submit={(text) => app.run.submitTyped(text)} />{/if}
