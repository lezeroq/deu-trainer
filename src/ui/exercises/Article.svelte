<script lang="ts">
  // The article exercise (app.js's viewExercise, "art", DESIGN 13): "___ Tisch", the gloss, der / die / das; a tap
  // is the answer. Once answered the right article(s) fill the gap, their buttons turn green, a wrong pick red, the
  // others dim.
  import type { RunView } from "../../app/run.ts";
  import type { Article } from "../../domain/types.ts";
  import { dropFocus } from "../actions/focus.ts";
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";
  import { glossClass, lenClass } from "../layout.ts";

  interface Props {
    view: RunView;
  }

  let { view }: Props = $props();
  const { app } = useUi();
  // a button's state once answered (read from the view at every change)
  const artClass = (v: RunView, a: Article): string => {
    const ex = v.ex;
    if (!v.fb || ex?.screen !== "art" || !ex.art) return "";
    return ex.art.right.includes(a) ? " ok" : ex.article === a ? " bad" : " dim";
  };
  // A tap: app.js draws the screen anew, which leaves the focus on nothing, so Enter goes on from the answer (the
  // keyboard map acts only on a key outside a button); a locked button does nothing and keeps it.
  function pick(a: Article): void {
    if (view.ex?.screen !== "art") return;
    const open = !view.fb;
    app.run.artAnswer(a);
    if (open) dropFocus();
  }
</script>

{#if view.ex?.screen === "art" && view.ex.art}<p class="art-word{lenClass(view.ex.art.noun)}" lang="de">
    <span class="gap">
      {#if view.fb}{view.ex.art.right.join("/")}{:else}&nbsp;{/if}
    </span>
    <span class="art-noun">{view.ex.art.noun}</span>
  </p>
  <p class="gloss{glossClass(view.ex.word.ru)}">{view.ex.word.ru}</p>
  <div class="articles art-pick" role="group" aria-label={t("ex.article")}>
    {#each view.ex.art.options as o (o)}<button
        type="button"
        class="art{artClass(view, o)}"
        data-act="art-answer"
        data-a={o}
        lang="de"
        aria-disabled={view.fb ? "true" : undefined}
        onclick={() => pick(o)}
      >
        {o}
      </button>{/each}
  </div>{/if}

<style>
  .art-word {
    margin: 8px 0 0;
    font: 700 36px/1.2 var(--round);
    letter-spacing: -0.01em;
    overflow-wrap: anywhere;
  }
  .art-word.len-l {
    font-size: 30px;
  }
  .art-word.len-xl {
    font-size: 25px;
  }
  .art-word .gap {
    display: inline-block;
    min-width: 2.6em;
    border-bottom: 3px solid var(--accent);
    color: var(--accent);
    line-height: 1.1;
    text-align: center;
  }
  .art-pick {
    gap: var(--gap-l);
    margin-top: 6px;
  }
  .art-pick .art {
    min-height: 72px;
    border-radius: var(--radius-m);
    font-size: 24px;
    box-shadow: var(--shadow);
  }
  .art-pick .art:active {
    background: var(--surface-2);
  }
</style>
