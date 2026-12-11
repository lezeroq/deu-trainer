<script lang="ts">
  // The forms typing, a verb's level 4a: the gloss, the persons of the sitting (none in a drill, which asks one), the
  // person asked, and its typed form (AnswerField, `data-form="slot"`).
  import type { RunView } from "../../app/run.ts";
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";
  import { glossClass } from "../layout.ts";
  import AnswerField from "../parts/AnswerField.svelte";
  import SitBar from "../parts/SitBar.svelte";
  import SlotPrompt from "../parts/SlotPrompt.svelte";

  interface Props {
    view: RunView;
  }

  let { view }: Props = $props();
  const { app } = useUi();
</script>

{#if view.ex?.screen === "ft"}<div class="prompt">
    <p class="ex-title">{t("ex.forms.type")}</p>
    <p class="gloss{glossClass(view.ex.word.ru)}">{view.ex.word.ru}</p>
    {#if view.mode !== "drill"}<SitBar {view} />{/if}
    <SlotPrompt {view} />
  </div>
  <AnswerField {view} submit={(text) => app.run.submitSlot(text)} />{/if}
