<script lang="ts">
  // The forms choice, a verb's level 1a (app.js's viewExercise, "fc"): the gloss, the persons of the sitting, the
  // person asked with its gap, the forms to choose from. A wrong pick shows the right one until "next" (the bar's
  // sit-next); a right one moves on to the next person.
  import type { RunView } from "../../app/run.ts";
  import { dropFocus } from "../actions/focus.ts";
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";
  import { glossClass, lenClass } from "../layout.ts";
  import SitBar from "../parts/SitBar.svelte";
  import SlotPrompt from "../parts/SlotPrompt.svelte";

  interface Props {
    view: RunView;
  }

  let { view }: Props = $props();
  const { app } = useUi();
  // an option's state while the right form is shown (read from the view at every change: `sit.shown` and `picked`
  // change in place)
  const optionClass = (v: RunView, i: number): string => {
    const ex = v.ex;
    if (ex?.screen !== "fc" || !ex.sit.shown) return "";
    return ex.options[i]!.ok ? " is-correct" : ex.picked === i ? " is-wrong" : " dim";
  };
  // A pick: app.js draws the screen anew, which leaves the focus on nothing, so Enter goes on from the answer (the
  // keyboard map acts only on a key outside a button); a locked option does nothing and keeps it.
  function pick(i: number): void {
    if (view.ex?.screen !== "fc") return;
    const open = !view.fb && !view.ex.sit.shown;
    app.run.fchoose(i);
    if (open) dropFocus();
  }
</script>

{#if view.ex?.screen === "fc"}<p class="ex-title">{t("ex.forms.choose")}</p>
  <p class="gloss{glossClass(view.ex.word.ru)}">{view.ex.word.ru}</p>
  <SitBar {view} />
  <SlotPrompt {view} />
  <div class="choices fchoices">
    {#each view.ex.options as o, i (i)}<button
        type="button"
        class="choice{optionClass(view, i)}{lenClass(o.text)}"
        data-act="fchoose"
        data-i={i}
        lang="de"
        aria-disabled={view.ex.sit.shown ? "true" : undefined}
        onclick={() => pick(i)}
      >
        {o.text}
      </button>{/each}
  </div>{/if}

<style>
  .fchoices {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .fchoices .choice {
    min-height: 58px;
    font-size: 21px;
    text-align: center;
  }
  .fchoices .choice.len-l {
    font-size: var(--text-l);
  }
</style>
