<script lang="ts">
  // The form in a sentence, a verb's level 5 (app.js's viewExercise, "fs"): the sentence with a field in each gap
  // (two for a separable verb) and the verb's two-stage bulb; a verb without such a sentence gets the person asked
  // and one field. Once answered the gaps show the form. The gaps keep what was typed in local state (Decision 9):
  // `submitGaps` gets them with the gap that has the focus and says where the focus goes and whether they stay
  // (not after a retry); no redraw writes them, so a note, the bulb or a set loaded keep the text and the caret.
  import type { At } from "../../app/peek.ts";
  import type { RunView } from "../../app/run.ts";
  import { dropFocus } from "../actions/focus.ts";
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";
  import Example from "../parts/Example.svelte";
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
  // a gap grows with what is typed into it (growGap): its first width tells nothing about the answer
  const grown = (text: string | undefined): string | undefined =>
    text && text.length > 4 ? `calc(${text.length + 1.5}ch + 8px)` : undefined;

  function onsubmit(e: SubmitEvent): void {
    e.preventDefault();
    const fields = form ? [...form.querySelectorAll<HTMLInputElement>(".gap-in")] : [];
    const typed = fields.map((f) => f.value);
    values = typed;
    const out = app.run.submitGaps(typed, fields.indexOf(document.activeElement as HTMLInputElement));
    if (!out) return;
    if (!out.keep) values = typed.map(() => "");
    // with the sheet the gaps let go of the focus, as AnswerField's field does; a drill's right answer (quiet) keeps
    // it, as the next exercise follows in a moment
    if (!view.fb) fields[out.focus]?.focus();
    else if (!view.fb.quiet) dropFocus();
  }
  // "don't know": app.js draws the screen with the answer, which leaves the focus on nothing
  function dontKnow(): void {
    app.run.dontKnow();
    dropFocus();
  }
</script>

{#snippet field(i: number)}<input
    class="gap-in{inSentence(view) ? '' : ' answer'}"
    id={inSentence(view) ? undefined : "answer"}
    data-i={i}
    type="text"
    lang="de"
    value={view.fb ? answered(view, i) : (values[i] ?? "")}
    aria-label={gapLabel(i, gapsOf(view))}
    autocapitalize="off"
    autocomplete="off"
    autocorrect="off"
    spellcheck="false"
    enterkeyhint={i === gapsOf(view) - 1 ? "done" : "next"}
    disabled={!!view.fb}
    style:width={inSentence(view) ? grown(values[i]) : undefined}
    oninput={(e) => (values[i] = e.currentTarget.value)}
  />{/snippet}
{#snippet gap(mark: string, i: number)}{#if view.fb}<span class="gap">{mark}</span>{:else}{@render field(
      i,
    )}{/if}{/snippet}
{#if view.ex?.screen === "fs"}<p class="ex-title">
    {t(view.ex.targets.length > 1 ? "ex.forms.gap2" : "ex.forms.gap")}
  </p>
  <form bind:this={form} class="typed" data-form="gaps" autocomplete="off" {onsubmit}>
    {#if view.ex.sentence}<Example
        wordId={view.ex.word.id}
        sentence={view.ex.sentence}
        cls="sentence fsent"
        hints={view.hints}
        {knows}
        {gap}
        forms={{ stage: view.ex.hintStage, infinitive: infinitiveOf(view.ex.word) }}
      />{:else}<SlotPrompt {view} />{@render field(0)}{/if}
    {#if view.ex.note}<p class="fb-note warn" role="status">{noteText(view.ex.note)}</p>{/if}
    <div class="row-btns typed-btns">
      <button type="button" class="btn" data-act="dont-know" disabled={!!view.fb} onclick={dontKnow}>
        {t("dontKnow")}
      </button><button type="submit" class="btn primary" disabled={!!view.fb}>{t("check")}</button>
    </div>
  </form>{/if}

<style>
  .gap-in {
    width: 4.6em;
    max-width: 100%;
    margin: 0 2px;
    padding: 0 4px;
    border: 0;
    border-bottom: 3px solid var(--accent);
    border-radius: 6px 6px 0 0;
    background: var(--accent-soft);
    color: var(--ink);
    font: inherit;
    line-height: 1.3;
    text-align: center;
    -webkit-appearance: none;
    appearance: none;
  }
  .gap-in:focus {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  .gap-in.answer {
    width: 100%;
    margin: 0;
    border: 2px solid var(--line);
    border-radius: var(--radius-m);
    background: var(--surface);
    text-align: left;
  }
</style>
