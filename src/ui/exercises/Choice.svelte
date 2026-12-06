<script lang="ts">
  // Level 1 (app.js's viewExercise, "1"): the gloss and two words to choose from; once answered the right one is
  // green, a wrong pick red, the other dimmed.
  import type { RunView } from "../../app/run.ts";
  import { dropFocus } from "../actions/focus.ts";
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";
  import { glossClass, lenClass } from "../layout.ts";

  interface Props {
    view: RunView;
  }

  let { view }: Props = $props();
  const { app } = useUi();
  // an option's state once answered (read from the view at every change)
  const optionClass = (v: RunView, i: number): string => {
    const ex = v.ex;
    if (!v.fb || ex?.screen !== "1") return "";
    return ex.options[i]!.ok ? " is-correct" : ex.picked === i ? " is-wrong" : " dim";
  };
  // A pick: app.js draws the screen anew, which leaves the focus on nothing, so Enter goes on from the answer (the
  // keyboard map acts only on a key outside a button); a locked option does nothing and keeps it.
  function pick(i: number): void {
    if (view.ex?.screen !== "1") return;
    const open = !view.fb;
    app.run.choose(i);
    if (open) dropFocus();
  }
</script>

{#if view.ex?.screen === "1"}<p class="ex-title">{t("ex.choose")}</p>
  <p class="gloss{glossClass(view.ex.word.ru)}">{view.ex.word.ru}</p>
  <div class="choices">
    {#each view.ex.options as o, i (i)}<button
        type="button"
        class="choice{optionClass(view, i)}{lenClass(o.text)}"
        data-act="choose"
        data-i={i}
        lang="de"
        aria-disabled={view.fb ? "true" : undefined}
        onclick={() => pick(i)}
      >
        {o.text}
      </button>{/each}
  </div>{/if}
