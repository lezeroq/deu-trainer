<script lang="ts">
  // A sentence card's level 3 (DESIGN 15.2, `sg`): the Russian, then the German sentence with a field in each blank
  // (one or two). Once answered the blanks show their words. The fields keep what was typed in local state, as the
  // verb's gaps do (FormsGap): `submitBlanks` gets them with the blank that has the focus and says where the focus
  // goes; no redraw writes them, so a note keeps the text and the caret.
  import type { RunView } from "../../app/run.ts";
  import * as X from "../../domain/exercises.ts";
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
  // what was typed in each blank, and the form that holds them
  let values = $state<string[]>([]);
  let form: HTMLFormElement | undefined = $state();

  const parts = $derived(X.sentenceParts(view.ex?.word.w ?? ""));
  // the blank of word `i` (its place among the blanks), or -1
  const blankOf = (v: RunView, i: number): number => (v.ex?.screen === "sg" ? v.ex.blanks.indexOf(i) : -1);
  const count = (v: RunView): number => (v.ex?.screen === "sg" ? v.ex.blanks.length : 0);
  // a blank grows with what is typed into it: its first width tells nothing about the answer
  const grown = (text: string | undefined): string | undefined =>
    text && text.length > 4 ? `calc(${text.length + 1.5}ch + 8px)` : undefined;

  function onsubmit(e: SubmitEvent): void {
    e.preventDefault();
    const fields = form ? [...form.querySelectorAll<HTMLInputElement>(".gap-in")] : [];
    const typed = fields.map((f) => f.value);
    values = typed;
    const out = app.run.submitBlanks(typed, fields.indexOf(document.activeElement as HTMLInputElement));
    if (!out) return;
    // with the sheet the fields let go of the focus; otherwise it goes where the run says
    if (!view.fb) fields[out.focus]?.focus();
    else dropFocus();
  }
  // "don't know": the screen is drawn with the answer, which leaves the focus on nothing
  function dontKnow(): void {
    app.run.dontKnow();
    dropFocus();
  }
</script>

{#if view.ex?.screen === "sg"}<p class="ex-title">
    {t(view.ex.blanks.length > 1 ? "ex.sentence.blanks" : "ex.sentence.blank")}
  </p>
  <p class="gloss{glossClass(view.ex.word.ru)}">{view.ex.word.ru}</p>
  <form bind:this={form} class="typed" data-form="blanks" autocomplete="off" {onsubmit}>
    <p class="sentence sent-de" lang="de">
      {#each parts as p, k (k)}{k ? " " : ""}{p.pre}{#if blankOf(view, p.i) < 0}{p.word}{:else if view.fb}<span
            class="gap"
          >
            {p.word}
          </span>{:else}<input
            class="gap-in"
            data-i={blankOf(view, p.i)}
            type="text"
            value={values[blankOf(view, p.i)] ?? ""}
            aria-label={t("ex.forms.gapInput", { n: blankOf(view, p.i) + 1 })}
            autocapitalize="off"
            autocomplete="off"
            autocorrect="off"
            spellcheck="false"
            enterkeyhint={blankOf(view, p.i) === count(view) - 1 ? "done" : "next"}
            style:width={grown(values[blankOf(view, p.i)])}
            oninput={(e) => (values[blankOf(view, p.i)] = e.currentTarget.value)}
          />{/if}{p.post}{/each}
    </p>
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
</style>
