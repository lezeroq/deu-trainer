<script lang="ts">
  // The form in a sentence, a verb's level 5: the sentence with a field in each gap (two for a separable verb) and the
  // verb's two-stage bulb; a verb without such a sentence gets the person asked and one field. Once answered the gaps
  // show the form. The gaps keep what was typed in local state, not in the view: `submitGaps` gets them with the gap
  // that has the focus and says where the focus goes and whether they stay (not after a retry); no redraw writes them,
  // so a note, the bulb or a set loaded keep the text and the caret.
  import type { At } from "../../app/peek.ts";
  import type { RunView } from "../../app/run.ts";
  import { submitGaps } from "../actions/fields.ts";
  import { dropFocus } from "../actions/focus.ts";
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";
  import Example from "../parts/Example.svelte";
  import GapField from "../parts/GapField.svelte";
  import SlotPrompt from "../parts/SlotPrompt.svelte";
  import { gapLabel, infinitiveOf, noteText } from "../text.ts";

  interface Props {
    view: RunView;
  }

  let { view }: Props = $props();
  const { app } = useUi();
  // what was typed in each gap, and the form that holds the gaps
  let values = $state<string[]>([]);
  let form: HTMLFormElement | undefined = $state();

  // a word of the sentence looks tappable when it is a word of the loaded sets; it reads the view, so the sentence
  // asks again at every view (a set loaded, switched)
  const knows = (word: string, at: At): boolean => {
    void view;
    return app.peek.knows(word, at);
  };
  // the number of gaps, and whether they sit in a sentence (else one full-width field)
  const gapsOf = (v: RunView): number => (v.ex?.screen === "fs" ? v.ex.targets.length : 1);
  const inSentence = (v: RunView): boolean => v.ex?.screen === "fs" && v.ex.sentence !== null;
  // once answered, a field shows what was typed (a verb without a sentence keeps its field)
  const answered = (v: RunView, i: number): string => (v.ex?.screen === "fs" ? (v.ex.typedGaps?.[i] ?? "") : "");

  function onsubmit(e: SubmitEvent): void {
    e.preventDefault();
    submitGaps(
      form,
      (typed, from) => app.run.submitGaps(typed, from),
      () => view,
      (typed) => (values = typed),
    );
  }
  // "don't know": the screen is drawn with the answer, which lets go of the focus
  function dontKnow(): void {
    app.run.dontKnow();
    dropFocus();
  }
</script>

{#snippet field(i: number)}<GapField
    {i}
    last={i === gapsOf(view) - 1}
    value={view.fb ? answered(view, i) : (values[i] ?? "")}
    label={gapLabel(i, gapsOf(view))}
    wide={!inSentence(view)}
    lang="de"
    disabled={!!view.fb}
    oninput={(text) => (values[i] = text)}
  />{/snippet}
{#snippet gap(mark: string, i: number)}{#if view.fb}<span class="gap">{mark}</span>{:else}{@render field(
      i,
    )}{/if}{/snippet}
{#if view.ex?.screen === "fs"}<form bind:this={form} class="typed" data-form="gaps" autocomplete="off" {onsubmit}>
    <div class="prompt">
      <p class="ex-title">
        {t(view.ex.targets.length > 1 ? "ex.forms.gap2" : "ex.forms.gap")}
      </p>
      {#if view.ex.sentence}<Example
          wordId={view.ex.word.id}
          sentence={view.ex.sentence}
          cls="sentence fsent"
          hints={view.hints}
          {knows}
          {gap}
          forms={{ inf: view.ex.infOpen, infinitive: infinitiveOf(view.ex.word) }}
        />{:else}<SlotPrompt {view} />{/if}
    </div>
    {#if !view.ex.sentence}{@render field(0)}{/if}
    {#if view.ex.note}<p class="fb-note warn" role="status">{noteText(view.ex.note)}</p>{/if}
    <div class="row-btns typed-btns">
      <button type="button" class="btn" data-act="dont-know" disabled={!!view.fb} onclick={dontKnow}>
        {t("dontKnow")}
      </button><button type="submit" class="btn primary" disabled={!!view.fb}>{t("check")}</button>
    </div>
  </form>{/if}
