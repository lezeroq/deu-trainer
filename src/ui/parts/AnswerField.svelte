<script lang="ts">
  // The typed answer: levels 5 and 5a (`data-form="typed"`: the field, the note, "don't know" and "check"), and a
  // sitting's typed form (`data-form="slot"`: the field, the right form after a wrong answer, then "next"; the person
  // asked is in the prompt card above). The field is not drawn from the view (Decision 9): the exercise is keyed on
  // `seq` and a sitting's person, so a new one gets an empty field; `submit`'s result writes it (what it keeps after a
  // note, "" for a retry); once answered, or once a sitting shows the right form, it is written once with what it
  // shows then (what was typed, or nothing after "don't know"). So a redraw keeps the text and the caret. A drill's
  // right answer stays in place, green, with a check (a wrong one red, with a cross).
  import { untrack } from "svelte";
  import type { RunView } from "../../app/run.ts";
  import { keepTyped, showAnswered } from "../actions/fields.ts";
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";
  import { noteText } from "../text.ts";
  import Icon from "./Icon.svelte";

  interface Props {
    view: RunView;
    submit: (text: string) => string | null;
  }

  let { view, submit }: Props = $props();
  const { app } = useUi();
  let field: HTMLInputElement | undefined = $state();

  // An answer that leaves the question open (a note, a retry) keeps the field and the keyboard: the
  // text stays and the focus is in the field, also when the note was already there.
  function onsubmit(e: SubmitEvent): void {
    e.preventDefault();
    if (field) keepTyped(field, submit(field.value));
  }
  // a drill's typed form: a right answer stays in place (green), a wrong one under the sheet (red)
  const drilled = (v: RunView): boolean => v.mode === "drill" && !!v.fb;
  // the sitting's field once answered: the right form shown, or a drill's answer
  const locked = (v: RunView): boolean => (v.ex?.screen === "ft" && v.ex.sit.shown) || drilled(v);
  const slotClass = (v: RunView): string => (drilled(v) && v.fb?.correct ? " ok" : locked(v) ? " bad" : "");
  // What the field shows once the answer is in (null while it is asked): levels 5 and 5a what was typed
  // after the answer; a sitting what was typed while it is locked, otherwise nothing (a third mistake ends it).
  const drawnText = (v: RunView): string | null => {
    const ex = v.ex;
    if (ex?.screen === "5" || ex?.screen === "5a") return v.fb ? (ex.typed ?? "") : null;
    if (ex?.screen !== "ft") return null;
    return locked(v) ? (ex.typed ?? "") : v.fb ? "" : null;
  };
  // a string from the view (not a part changed in place): the field is written when it changes
  const drawn = $derived(drawnText(view));
  // with the sheet the field and its buttons let go of the focus (a drill's right answer keeps it)
  $effect(() =>
    showAnswered(
      field,
      drawn,
      untrack(() => !!view.fb && !view.fb.quiet),
    ),
  );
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
  </form>{:else if view.ex?.screen === "ft"}<form class="typed" data-form="slot" autocomplete="off" {onsubmit}>
    <div class="field">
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
      />{#if slotClass(view)}<span class="field-mark{slotClass(view)}" aria-hidden="true">
          <Icon name={slotClass(view) === " ok" ? "check" : "cross"} />
        </span>{/if}
    </div>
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
  /* the field with its mark at the right end */
  .field {
    position: relative;
  }
  .answer.bad,
  .answer.ok {
    padding-right: 52px;
  }
  .answer.bad {
    background: var(--bad-soft);
    color: var(--bad);
  }
  .answer.ok {
    background: var(--ok-soft);
    color: var(--ok);
  }
  .answer.bad:focus {
    border-color: var(--bad);
  }
  .answer.ok:focus {
    border-color: var(--ok);
  }
  .field-mark {
    position: absolute;
    top: 50%;
    right: 20px;
    display: grid;
    transform: translateY(-50%);
  }
  .field-mark.ok {
    color: var(--ok);
  }
  .field-mark.bad {
    color: var(--bad);
  }
  .field-mark :global(svg) {
    width: 22px;
    height: 22px;
    stroke-width: 3;
  }
  /* the right form after a wrong one: the ok chip */
  .fcorr {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 var(--gap-m);
    margin: 0;
    padding: 10px 18px;
    border-radius: 22px;
    background: var(--ok-soft);
    color: var(--ok);
    font: 700 var(--text-m) / 1.3 var(--round);
  }
  .fcorr b {
    font: 800 22px/1.2 var(--round);
    overflow-wrap: anywhere;
  }
</style>
