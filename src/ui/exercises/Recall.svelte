<script lang="ts">
  // Level 5a: the gloss, the article where it is asked, the word typed from memory. A past card's levels 3 and 4 (pt,
  // pf) ask "kommen → Präteritum" with the past translation as a hint (DESIGN 16.2).
  import { PAST_LEVELS } from "../../app/exercise.ts";
  import type { RunView } from "../../app/run.ts";
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";
  import { glossClass } from "../layout.ts";
  import { pastPrompt } from "../text.ts";
  import AnswerField from "../parts/AnswerField.svelte";
  import ArticlePicker from "../parts/ArticlePicker.svelte";

  interface Props {
    view: RunView;
  }

  let { view }: Props = $props();
  const { app } = useUi();
</script>

{#if view.ex?.screen === "5a"}<div class="prompt">
    {#if PAST_LEVELS[view.ex.level]}<p class="ex-title">{t("ex.forms.type")}</p>
      <p class="gloss past-q" lang="de">{pastPrompt(view.ex.word, PAST_LEVELS[view.ex.level]!)}</p>
      <p class="hint">{t("ex.hint", { gloss: view.ex.word.ru })}</p>{:else}<p class="ex-title">{t("ex.recall")}</p>
      <p class="gloss{glossClass(view.ex.word.ru)}">{view.ex.word.ru}</p>{/if}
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
