<script lang="ts">
  // A sentence card's level 3 (DESIGN 15.2, `sg`): the Russian, then the German sentence with a field in each blank
  // (one or two). Once answered the blanks show their words. The fields keep what was typed in local state, as the
  // verb's gaps do (FormsGap): `submitBlanks` gets them with the blank that has the focus and says where the focus
  // goes; no redraw writes them, so a note keeps the text and the caret.
  import type { RunView } from "../../app/run.ts";
  import * as X from "../../domain/exercises.ts";
  import { submitGaps } from "../actions/fields.ts";
  import { dropFocus } from "../actions/focus.ts";
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";
  import { glossClass } from "../layout.ts";
  import GapField from "../parts/GapField.svelte";
  import { noteText } from "../text.ts";

  interface Props {
    view: RunView;
  }

  let { view }: Props = $props();
  const { app } = useUi();
  // what was typed in each blank, and the form that holds them
  let values = $state<string[]>([]);
  let form: HTMLFormElement | undefined = $state();

  const parts = $derived(X.sentenceParts(view.ex?.word.w ?? ""));
  // the blank of word `i` (its place among the blanks), or -1
  const blankOf = (v: RunView, i: number): number => (v.ex?.screen === "sg" ? v.ex.blanks.indexOf(i) : -1);
  const count = (v: RunView): number => (v.ex?.screen === "sg" ? v.ex.blanks.length : 0);

  function onsubmit(e: SubmitEvent): void {
    e.preventDefault();
    submitGaps(
      form,
      (typed, from) => app.run.submitBlanks(typed, from),
      () => view,
      (typed) => (values = typed),
    );
  }
  // "don't know": the screen is drawn with the answer, which leaves the focus on nothing
  function dontKnow(): void {
    app.run.dontKnow();
    dropFocus();
  }
</script>

{#if view.ex?.screen === "sg"}<form bind:this={form} class="typed" data-form="blanks" autocomplete="off" {onsubmit}>
    <div class="prompt">
      <p class="ex-title">
        {t(view.ex.blanks.length > 1 ? "ex.sentence.blanks" : "ex.sentence.blank")}
      </p>
      <p class="gloss{glossClass(view.ex.word.ru)}">{view.ex.word.ru}</p>
      <p class="sentence sent-de" lang="de">
        {#each parts as p, k (k)}{k ? " " : ""}{p.pre}{#if blankOf(view, p.i) < 0}{p.word}{:else if view.fb}<span
              class="gap"
            >
              {p.word}
            </span>{:else}<GapField
              i={blankOf(view, p.i)}
              last={blankOf(view, p.i) === count(view) - 1}
              value={values[blankOf(view, p.i)] ?? ""}
              label={t("ex.forms.gapInput", { n: blankOf(view, p.i) + 1 })}
              oninput={(text) => (values[blankOf(view, p.i)] = text)}
            />{/if}{p.post}{/each}
      </p>
    </div>
    {#if view.ex.note}<p class="fb-note warn" role="status">{noteText(view.ex.note)}</p>{/if}
    <div class="row-btns typed-btns">
      <button type="button" class="btn" data-act="dont-know" disabled={!!view.fb} onclick={dontKnow}>
        {t("dontKnow")}
      </button><button type="submit" class="btn primary" disabled={!!view.fb}>{t("check")}</button>
    </div>
  </form>{/if}
