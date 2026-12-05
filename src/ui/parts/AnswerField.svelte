<script lang="ts">
  // The typed answer (app.js's forms with `#answer`): levels 5 and 5a (`data-form="typed"`: the field, the note,
  // "don't know" and "check"), and a sitting's typed form (`data-form="slot"`: the person asked, the field, the right
  // form after a wrong answer, then "next"). The field is not drawn from the view (Decision 9): the exercise is keyed
  // on `seq` and a sitting's person, so a new one gets an empty field; `submit`'s result writes it (what it keeps
  // after a note, "" for a retry); once answered, or once a sitting shows the right form, it is written once with
  // what app.js draws then (what was typed, or nothing after "don't know"). So a redraw keeps the text and the caret.
  // A drill's right answer stays in place, green.
  import { untrack } from "svelte";
  import type { RunView } from "../../app/run.ts";
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";
  import { noteText } from "../text.ts";
  import SlotPrompt from "./SlotPrompt.svelte";

  interface Props {
    view: RunView;
    submit: (text: string) => string | null;
  }

  let { view, submit }: Props = $props();
  const { app } = useUi();
  let form: HTMLFormElement | undefined = $state();
  let field: HTMLInputElement | undefined = $state();

  // An answer that leaves the question open (a note, a retry) keeps the field and the keyboard: app.js draws the
  // screen anew with the text kept and the focus in the field, also when the note was already there.
  function onsubmit(e: SubmitEvent): void {
    e.preventDefault();
    if (!field) return;
    const keep = submit(field.value);
    if (keep === null) return;
    field.value = keep;
    field.focus();
  }
  // a drill's typed form: a right answer stays in place (green), a wrong one under the sheet (red)
  const drilled = (v: RunView): boolean => v.mode === "drill" && !!v.fb;
  // the sitting's field once answered: the right form shown, or a drill's answer
  const locked = (v: RunView): boolean => (v.ex?.screen === "ft" && v.ex.sit.shown) || drilled(v);
  const slotClass = (v: RunView): string => (drilled(v) && v.fb?.correct ? " ok" : locked(v) ? " bad" : "");
  // What app.js draws in the field once the answer is in (null while it is asked): levels 5 and 5a what was typed
  // after the answer; a sitting what was typed while it is locked, otherwise nothing (a third mistake ends it).
  const drawnText = (v: RunView): string | null => {
    const ex = v.ex;
    if (ex?.screen === "5" || ex?.screen === "5a") return v.fb ? (ex.typed ?? "") : null;
    if (ex?.screen !== "ft") return null;
    return locked(v) ? (ex.typed ?? "") : v.fb ? "" : null;
  };
  // a string from the view (not a part changed in place): the field is written when it changes
  const drawn = $derived(drawnText(view));
  $effect(() => {
    if (!field || drawn === null) return;
    field.value = drawn;
    // with the sheet app.js draws the screen anew, which leaves the field and its buttons without the focus (the
    // keyboard goes down; Enter goes on from the sheet, as the keyboard map acts only on a key outside a button)
    const active = document.activeElement;
    if (untrack(() => !!view.fb && !view.fb.quiet) && active instanceof HTMLElement && form?.contains(active))
      active.blur();
  });
</script>

{#snippet dontKnow()}<button
    type="button"
    class="btn"
    data-act="dont-know"
    disabled={!!view.fb}
    onclick={() => app.run.dontKnow()}
  >
    {t("dontKnow")}
  </button>{/snippet}
{#if view.ex?.screen === "5" || view.ex?.screen === "5a"}<form
    bind:this={form}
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
      {@render dontKnow()}<button type="submit" class="btn primary" disabled={!!view.fb}>{t("check")}</button>
    </div>
  </form>{:else if view.ex?.screen === "ft"}<form
    bind:this={form}
    class="typed"
    data-form="slot"
    autocomplete="off"
    {onsubmit}
  >
    <SlotPrompt {view} />
    <input
      bind:this={field}
      id="answer"
      class="answer{slotClass(view)}"
      type="text"
      lang="de"
      aria-label={t("ex.forms.input")}
      autocapitalize="off"
      autocomplete="off"
      autocorrect="off"
      spellcheck="false"
      enterkeyhint={locked(view) ? "next" : "done"}
      readonly={locked(view)}
    />
    {#if view.ex.sit.shown}<p class="fcorr" role="status">
        <span>{t("fb.correct")}</span>
        <b lang="de">{view.ex.target}</b>
      </p>{/if}
    {#if view.ex.note}<p class="fb-note warn" role="status">{noteText(view.ex.note)}</p>{/if}
    <div class="row-btns typed-btns">
      {#if view.ex.sit.shown}<button type="submit" class="btn primary">
          {t("next")}
        </button>{:else}{@render dontKnow()}<button type="submit" class="btn primary" disabled={drilled(view)}>
          {t("check")}
        </button>{/if}
    </div>
  </form>{/if}

<style>
  .answer.bad {
    border-color: var(--bad);
    color: var(--bad);
  }
  .answer.ok {
    border-color: var(--ok);
    background: var(--ok-soft);
    color: var(--ok);
  }
  .fcorr {
    margin: 0;
    padding: 10px 12px;
    border-radius: var(--radius-s);
    background: var(--ok-soft);
    color: var(--ok);
    font-size: var(--text-m);
  }
  .fcorr b {
    font: 700 22px/1.2 var(--round);
  }
</style>
