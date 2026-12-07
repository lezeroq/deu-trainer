<script lang="ts">
  // A sentence card's levels 4 and 5 (DESIGN 15.2, `sh` and `sw`): the Russian, at level 4 the German sentence as its
  // first letters, and the sentence typed into a field that wraps. Enter checks (Shift+Enter is no new line either:
  // a sentence is one line). The field is not drawn from the view: the exercise is keyed on `seq`, so a new one gets
  // an empty field; a note keeps the text; once answered it shows what was typed.
  import { untrack } from "svelte";
  import type { RunView } from "../../app/run.ts";
  import { dropFocus } from "../actions/focus.ts";
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";
  import { glossClass } from "../layout.ts";
  import { noteText } from "../text.ts";

  interface Props {
    view: RunView;
  }

  let { view }: Props = $props();
  const { app } = useUi();
  let field: HTMLTextAreaElement | undefined = $state();

  function submit(): void {
    if (!field) return;
    const keep = app.run.submitSentence(field.value);
    if (keep === null) return;
    field.value = keep;
    field.focus();
  }
  function onsubmit(e: SubmitEvent): void {
    e.preventDefault();
    submit();
  }
  // Enter (with Shift too) checks instead of a new line: the line break is asked for after the key's own listeners
  // (the keyboard map's, which acts on the sheet once it is open) and on phones' keyboards too.
  function onbeforeinput(e: InputEvent): void {
    if (e.inputType !== "insertLineBreak" && e.inputType !== "insertParagraph") return;
    e.preventDefault();
    submit();
  }
  // what was typed, once answered (null while it is asked)
  const drawn = $derived(
    view.fb && (view.ex?.screen === "sh" || view.ex?.screen === "sw") ? (view.ex.typed ?? "") : null,
  );
  $effect(() => {
    if (!field || drawn === null) return;
    field.value = drawn;
    // with the sheet the field lets go of the focus (the keyboard goes down; Enter goes on from the sheet)
    if (untrack(() => !!view.fb)) dropFocus();
  });
  function dontKnow(): void {
    app.run.dontKnow();
    dropFocus();
  }
</script>

{#if view.ex?.screen === "sh" || view.ex?.screen === "sw"}<p class="ex-title">
    {t(view.ex.screen === "sh" ? "ex.sentence.hint" : "ex.sentence.write")}
  </p>
  <p class="gloss{glossClass(view.ex.word.ru)}">{view.ex.word.ru}</p>
  {#if view.ex.screen === "sh"}<p class="hint-line" lang="de">{view.ex.hint}</p>{/if}
  <form class="typed" data-form="sentence" autocomplete="off" {onsubmit}>
    <textarea
      bind:this={field}
      id="answer"
      class="answer sent-in"
      lang="de"
      rows="3"
      aria-label={t("ex.sentence.input")}
      autocapitalize="off"
      autocomplete="off"
      autocorrect="off"
      spellcheck="false"
      enterkeyhint="done"
      disabled={!!view.fb}
      {onbeforeinput}></textarea>
    {#if view.ex.note}<p class="fb-note warn" role="status">{noteText(view.ex.note)}</p>{/if}
    <div class="row-btns typed-btns">
      <button type="button" class="btn" data-act="dont-know" disabled={!!view.fb} onclick={dontKnow}>
        {t("dontKnow")}
      </button><button type="submit" class="btn primary" disabled={!!view.fb}>{t("check")}</button>
    </div>
  </form>{/if}

<style>
  .hint-line {
    margin: 0;
    font: 600 21px/1.4 var(--mono);
    letter-spacing: 0.08em;
    overflow-wrap: anywhere;
  }
  .sent-in {
    display: block;
    resize: none;
    font-size: 21px;
    line-height: 1.3;
    overflow-wrap: anywhere;
  }
</style>
