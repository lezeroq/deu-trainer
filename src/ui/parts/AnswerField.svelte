<script lang="ts">
  // The typed answer of levels 5 and 5a (app.js's `data-form="typed"` form): the field, the note, "don't know" and
  // "check". The field is not drawn from the view (Decision 9): the exercise is keyed on `seq`, so a new one gets an
  // empty field; `submit`'s result writes it (what it keeps after a note, "" for a retry); once answered it shows
  // what was typed. So a redraw keeps the text and the caret.
  import type { RunView } from "../../app/run.ts";
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";
  import { noteText } from "../text.ts";

  interface Props {
    view: RunView;
    submit: (text: string) => string | null;
  }

  let { view, submit }: Props = $props();
  const { app } = useUi();
  let field: HTMLInputElement | undefined = $state();

  function onsubmit(e: SubmitEvent): void {
    e.preventDefault();
    if (!field) return;
    const keep = submit(field.value);
    if (keep !== null) field.value = keep;
  }
</script>

{#if view.ex?.screen === "5" || view.ex?.screen === "5a"}<form
    class="typed"
    data-form="typed"
    autocomplete="off"
    {onsubmit}
  >
    <input
      bind:this={field}
      id="answer"
      class="answer"
      type="text"
      lang="de"
      value={view.fb ? (view.ex.typed ?? "") : ""}
      aria-label={t("ex.input")}
      autocapitalize="off"
      autocomplete="off"
      autocorrect="off"
      spellcheck="false"
      enterkeyhint="done"
      disabled={!!view.fb}
    />
    {#if view.ex.note}<p class="fb-note warn" role="status">{noteText(view.ex.note)}</p>{/if}
    <div class="row-btns typed-btns">
      <button type="button" class="btn" data-act="dont-know" disabled={!!view.fb} onclick={() => app.run.dontKnow()}>
        {t("dontKnow")}
      </button><button type="submit" class="btn primary" disabled={!!view.fb}>{t("check")}</button>
    </div>
  </form>{/if}
