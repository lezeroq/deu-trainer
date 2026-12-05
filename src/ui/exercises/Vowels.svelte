<script lang="ts">
  // Level 2 (app.js's viewExercise, "2", and charBoxes): the word's letters in boxes with its vowels blanked, and the
  // vowel keys. Nothing is judged before "check": filled blanks look alike; after it right, wrong and shown. The
  // blanks are the run's, filled in place (Decision 4): every read goes through the view.
  import type { Vowels } from "../../app/exercise.ts";
  import type { RunView } from "../../app/run.ts";
  import * as X from "../../domain/exercises.ts";
  import { dropFocus } from "../actions/focus.ts";
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";
  import { boxesClass, charGroups, glossClass } from "../layout.ts";

  interface Props {
    view: RunView;
  }

  let { view }: Props = $props();
  const { app } = useUi();
  // the blank at character `i`: what it shows (its letter once answered and left empty); blank `bi`'s state. `bi`
  // (a {@const} in the markup) is the blank's number, a plain number of the exercise as built.
  const shown = (v: Vowels, i: number, answered: boolean): string =>
    v.filled[v.blanks.indexOf(i)] ?? (answered ? v.chars[i]! : "");
  const blankClass = (v: Vowels, bi: number, answered: boolean): string => {
    if (!answered) return `${v.filled[bi] ? " filled" : ""}${bi === v.sel ? " cur" : ""}`;
    const mark = X.judgeBlanks(v.filled, v.need).marks[bi];
    return mark === true ? " ok" : mark === false ? " bad" : " shown";
  };
  // A key or a blank tapped: app.js draws the screen anew, which leaves the focus on nothing, so Enter checks and
  // the letter keys fill (the keyboard map acts on Enter only outside a button). A key with no blank to fill does
  // nothing there (no new view) and keeps it; the keys and blanks are off once answered.
  function vowel(c: string): void {
    const before = view;
    app.run.vowel(c);
    if (view !== before) dropFocus();
  }
  function vblank(bi: number): void {
    app.run.vblank(bi);
    dropFocus();
  }
</script>

{#if view.ex?.screen === "2"}<p class="ex-title">{t("ex.vowels")}</p>
  <p class="gloss{glossClass(view.ex.word.ru)}">{view.ex.word.ru}</p>
  <div class="boxes{boxesClass(view.ex.vowels.chars)}" lang="de">
    {#each charGroups(view.ex.vowels.chars) as g, gi (gi)}<span class="bgroup">
        {#each g as i (i)}{@const bi = view.ex.vowels.blanks.indexOf(i)}{#if bi < 0}<span class="cell">
              {view.ex.vowels.chars[i]}
            </span>{:else}<button
              type="button"
              class="cell blank{blankClass(view.ex.vowels, bi, !!view.fb)}"
              data-act="vblank"
              data-b={bi}
              disabled={!!view.fb}
              aria-pressed={bi === view.ex.vowels.sel}
              aria-label={shown(view.ex.vowels, i, !!view.fb) ? undefined : t("ex.forms.gapInput", { n: bi + 1 })}
              onclick={() => vblank(bi)}
            >
              {shown(view.ex.vowels, i, !!view.fb)}
            </button>{/if}{/each}
      </span>{/each}
  </div>
  <div class="keys vowels">
    {#each view.ex.vowels.options as c (c)}<button
        type="button"
        class="key"
        data-act="vowel"
        data-c={c}
        disabled={!!view.fb}
        lang="de"
        onclick={() => vowel(c)}
      >
        {c}
      </button>{/each}
  </div>{/if}

<style>
  .cell.blank.filled {
    border-style: solid;
    border-color: var(--line);
    box-shadow: var(--shadow);
  }
  .cell.blank.cur {
    border: 2px solid var(--accent);
    background: var(--accent-soft);
  }
  .cell.shown {
    border: 1.5px solid var(--warn);
    color: var(--warn);
  }
  .keys.vowels {
    grid-template-columns: repeat(6, minmax(0, 1fr));
  }
</style>
