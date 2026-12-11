<script lang="ts">
  // Level 1: the gloss and two words to choose from; once answered the right one is green, a wrong pick red, the other
  // dimmed. A past card's levels 1 and 2 (pc, pp) ask "kommen → Präteritum" in place of the gloss (DESIGN 16.2).
  import { PAST_LEVELS } from "../../app/exercise.ts";
  import type { RunView } from "../../app/run.ts";
  import { dropFocus } from "../actions/focus.ts";
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";
  import { glossClass, lenClass } from "../layout.ts";
  import { pastPrompt } from "../text.ts";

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
  // A pick: the screen is drawn anew, which lets go of the focus, so Enter goes on from the answer (the
  // keyboard map acts only on a key outside a button); a locked option does nothing and keeps it.
  function pick(i: number): void {
    if (view.ex?.screen !== "1") return;
    const open = !view.fb;
    app.run.choose(i);
    if (open) dropFocus();
  }
</script>

{#if view.ex?.screen === "1"}<div class="prompt">
    {#if PAST_LEVELS[view.ex.level]}<p class="ex-title">{t("ex.forms.choose")}</p>
      <p class="gloss past-q" lang="de">{pastPrompt(view.ex.word, PAST_LEVELS[view.ex.level]!)}</p>{:else}<p
        class="ex-title"
      >
        {t("ex.choose")}
      </p>
      <p class="gloss{glossClass(view.ex.word.ru)}">{view.ex.word.ru}</p>{/if}
  </div>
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
