<script lang="ts">
  // The forms typing, a verb's level 4a (app.js's viewExercise, "ft"): the gloss, the persons of the sitting (none in
  // a drill, which asks one), and the typed form of the person asked (AnswerField, `data-form="slot"`).
  import type { RunView } from "../../app/run.ts";
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";
  import { glossClass } from "../layout.ts";
  import AnswerField from "../parts/AnswerField.svelte";
  import SitBar from "../parts/SitBar.svelte";

  interface Props {
    view: RunView;
  }

  let { view }: Props = $props();
  const { app } = useUi();
</script>

{#if view.ex?.screen === "ft"}<p class="ex-title">{t("ex.forms.type")}</p>
  <p class="gloss{glossClass(view.ex.word.ru)}">{view.ex.word.ru}</p>
  {#if view.mode !== "drill"}<SitBar {view} />{/if}
  <AnswerField {view} submit={(text) => app.run.submitSlot(text)} />{/if}
