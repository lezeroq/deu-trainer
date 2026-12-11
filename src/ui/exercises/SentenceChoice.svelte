<script lang="ts">
  // A sentence card's level 1 (DESIGN 15.2, `sc`): the German sentence and its translation among two others; once
  // answered the right one is green, a wrong pick red, the other dimmed.
  import type { RunView } from "../../app/run.ts";
  import { dropFocus } from "../actions/focus.ts";
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";

  interface Props {
    view: RunView;
  }

  let { view }: Props = $props();
  const { app } = useUi();
  // an option's state once answered (read from the view at every change)
  const optionClass = (v: RunView, i: number): string => {
    const ex = v.ex;
    if (!v.fb || ex?.screen !== "sc") return "";
    return ex.options[i]!.ok ? " is-correct" : ex.picked === i ? " is-wrong" : " dim";
  };
  // A pick is the answer: the focus goes with it, so Enter goes on from the sheet (as level 1 of a word).
  function pick(i: number): void {
    if (view.ex?.screen !== "sc") return;
    const open = !view.fb;
    app.run.choose(i);
    if (open) dropFocus();
  }
</script>

{#if view.ex?.screen === "sc"}<div class="prompt">
    <p class="ex-title">{t("ex.sentence.choose")}</p>
    <p class="sent-de" lang="de">{view.ex.word.w}</p>
  </div>
  <div class="choices">
    {#each view.ex.options as o, i (i)}<button
        type="button"
        class="choice sent-ru{optionClass(view, i)}"
        data-act="choose"
        data-i={i}
        aria-disabled={view.fb ? "true" : undefined}
        onclick={() => pick(i)}
      >
        {o.text}
      </button>{/each}
  </div>{/if}

<style>
  .sent-ru {
    min-height: 56px;
    font: 700 var(--text-l) / 1.3 var(--round);
  }
</style>
