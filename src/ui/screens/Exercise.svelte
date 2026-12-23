<script lang="ts">
  // The run's screen: the top row with the close button, the meter and the day's count, the badge as the prompt card's
  // tab with "I know this", the exercise of view.ex.screen with its bar, the feedback sheet, or after a drill's right
  // answer the layer over the screen whose tap goes on at once; the done screen when nothing is left. An exercise is drawn anew when its `seq` changes, and in
  // a sitting when the person asked changes: a new one gets empty fields. The parts the run changes in
  // place are read through the view.
  import type { Badge } from "../../app/feedback.ts";
  import type { RunView } from "../../app/run.ts";
  import { untrack } from "svelte";
  import type { Component } from "svelte";
  import { DAY_GOAL } from "../../app/home.ts";
  import { dropFocus, focusAnswer } from "../actions/focus.ts";
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";
  import ArticleExercise from "../exercises/Article.svelte";
  import Card from "../exercises/Card.svelte";
  import Choice from "../exercises/Choice.svelte";
  import FormsChoice from "../exercises/FormsChoice.svelte";
  import FormsGap from "../exercises/FormsGap.svelte";
  import FormsTyping from "../exercises/FormsTyping.svelte";
  import Gap from "../exercises/Gap.svelte";
  import Recall from "../exercises/Recall.svelte";
  import SentenceBlanks from "../exercises/SentenceBlanks.svelte";
  import SentenceChoice from "../exercises/SentenceChoice.svelte";
  import SentenceOrder from "../exercises/SentenceOrder.svelte";
  import SentenceTyping from "../exercises/SentenceTyping.svelte";
  import TilesExercise from "../exercises/Tiles.svelte";
  import VowelsExercise from "../exercises/Vowels.svelte";
  import FeedbackSheet from "../parts/FeedbackSheet.svelte";
  import Icon from "../parts/Icon.svelte";
  import LevelBadge from "../parts/LevelBadge.svelte";
  import Done from "./Done.svelte";

  const { app } = useUi();
  const r = app.run.state;

  // The answer field keeps the keyboard up whenever the exercise is drawn anew: a new exercise or person, an answer, a
  // sitting's right form shown, a note, a retry, an article picked. Not after a light bulb (a translation or the
  // verb's hint opens without a redraw: the focus stays where it is).
  const focusAt = (v: RunView | null): string => {
    const ex = v?.ex;
    if (!v || !ex) return "";
    const sit = ex.screen === "fc" || ex.screen === "ft" ? `${ex.sit.i}.${ex.sit.shown}` : "";
    return [v.seq, sit, !!v.fb, ex.note ?? "", ex.retried, ex.article ?? ""].join("|");
  };
  const focusKey = $derived(focusAt($r));
  $effect(() => {
    void focusKey;
    focusAnswer(
      untrack(() => $r),
      document,
    );
  });

  // the day's exercises on the meter, in per cent of the day's goal. The day's line is drawn anew when the count
  // changes, so the meter's width transition never runs: the meter is drawn at its new width
  const pct = (ex: number): number => Math.min(100, Math.round((ex / DAY_GOAL) * 100));
  type Screen = NonNullable<RunView["ex"]>["screen"];
  // The component of each screen: a new screen fails the type check until it has one.
  const SCREENS: Record<Screen, Component<{ view: RunView }>> = {
    "0": Card,
    "1": Choice,
    "2": VowelsExercise,
    "3": TilesExercise,
    "4": TilesExercise,
    "5": Gap,
    "5a": Recall,
    fc: FormsChoice,
    ft: FormsTyping,
    fs: FormsGap,
    art: ArticleExercise,
    sc: SentenceChoice,
    so: SentenceOrder,
    sg: SentenceBlanks,
    sh: SentenceTyping,
    sw: SentenceTyping,
  };
  // The bar under each screen until it is answered: the card's "next"; "don't know"; a sitting's "don't know", or
  // "next" while the right form is shown; "don't know" and "check", which waits for the view's `checkable` (level 2,
  // levels 3 and 4, a sentence's word order); none where the exercise's own form has its buttons.
  type Bar = "card" | "dontKnow" | "sitting" | "vowels" | "tiles" | "order" | null;
  const BARS: Record<Screen, Bar> = {
    "0": "card",
    "1": "dontKnow",
    "2": "vowels",
    "3": "tiles",
    "4": "tiles",
    "5": null,
    "5a": null,
    fc: "sitting",
    ft: null,
    fs: null,
    art: "dontKnow",
    sc: "dontKnow",
    so: "order",
    sg: null,
    sh: null,
    sw: null,
  };
  const CHECKS: Record<"vowels" | "tiles" | "order", { act: string; cmd: () => void }> = {
    vowels: { act: "check-vowels", cmd: () => app.run.checkVowels() },
    tiles: { act: "check-tiles", cmd: () => app.run.checkTiles() },
    order: { act: "check-order", cmd: () => app.run.checkOrder() },
  };
  // "don't know" and "check": with the answer the screen is drawn anew, which lets go of the focus (the
  // button turns off too), so Enter goes on from the sheet; "check" without the article only shows a toast and
  // keeps it. In a sitting "don't know" gives way to "next".
  function answer(cmd: () => void): void {
    cmd();
    if ($r?.fb) dropFocus();
  }
  // the colour of the prompt's tab and band (DESIGN 22.2): a level's, a lettered level its number's; the article
  // exercise and a drill, which are no level, surface 2
  const levelColour = (b: Badge | null): string =>
    b?.kind === "level" ? `var(--lv${b.n.charAt(0)})` : "var(--surface-2)";
  // what draws the exercise anew: a new exercise, or the next person of a sitting (`sit.i` changes in place)
  const drawn = (v: RunView): string => {
    const ex = v.ex;
    return ex?.screen === "fc" || ex?.screen === "ft" ? `${v.seq}:${ex.sit.i}` : `${v.seq}`;
  };
</script>

{#snippet dontKnow()}<button
    type="button"
    class="btn"
    data-act="dont-know"
    disabled={!!$r?.fb}
    onclick={() => answer(() => app.run.dontKnow())}
  >
    {t("dontKnow")}
  </button>{/snippet}
{#if $r}{#key $r.day.exercises}<div class="focus-top">
      <button
        type="button"
        class="icon-btn close-disc"
        data-act="close-run"
        aria-label={t("close")}
        onclick={() => app.run.close()}
      >
        <Icon name="close" />
      </button>
      <div
        class="meter"
        role="progressbar"
        aria-valuemin="0"
        aria-valuemax={DAY_GOAL}
        aria-valuenow={Math.min($r.day.exercises, DAY_GOAL)}
      >
        <span style="width:{pct($r.day.exercises)}%"></span>
      </div>
      <p class="run-meta">
        <span aria-hidden="true">
          {$r.day.exercises}&nbsp;{t("kpi.exercises.short")} · {$r.day.learned}&nbsp;{t("kpi.learnedToday.short")}
        </span><span class="vh">{t("run.progress", { ex: $r.day.exercises, learned: $r.day.learned })}</span>
      </p>
    </div>{/key}
  {#if $r.done}<Done view={$r} />{:else if $r.ex}{#key drawn($r)}{@const Screen = SCREENS[$r.ex.screen]}{@const bar =
        BARS[$r.ex.screen]}
      <div class="ex-badges" style:--lvc={levelColour($r.badge)}>
        {#if $r.badge}<LevelBadge badge={$r.badge} />{/if}{#if $r.canKnow}<button
            type="button"
            class="know-btn"
            data-act="know-now"
            onclick={() => app.run.knowNow()}
          >
            <span><Icon name="check" />{t("ex.know")}</span>
          </button>{/if}
      </div>
      <div
        class="exercise{$r.fb ? ' answered' : ''}"
        style:--lvc={levelColour($r.badge)}
        data-level={$r.ex.level}
        data-screen={$r.ex.screen}
        data-id={$r.ex.id}
      >
        <Screen view={$r} />
      </div>
      {#if !$r.fb}{#if bar === "card"}<div class="actionbar">
            <button type="button" class="btn primary" data-act="card-next" onclick={() => app.run.cardNext()}>
              {t("next")}
            </button>
          </div>{:else if bar === "dontKnow"}<div class="actionbar">
            {@render dontKnow()}
          </div>{:else if bar === "sitting"}<div class="actionbar">
            {#if "sit" in $r.ex && $r.ex.sit.shown}<button
                type="button"
                class="btn primary"
                data-act="sit-next"
                onclick={() => app.run.sitNext()}
              >
                {t("next")}
              </button>{:else}{@render dontKnow()}{/if}
          </div>{:else if bar}<div class="actionbar">
            {@render dontKnow()}<button
              type="button"
              class="btn primary"
              data-act={CHECKS[bar].act}
              disabled={!$r.checkable}
              onclick={() => answer(CHECKS[bar].cmd)}
            >
              {t("check")}
            </button>
          </div>{/if}{/if}
      {#if $r.fb && !$r.fb.quiet}<FeedbackSheet view={$r} />{/if}{#if $r.fb?.quiet}<div
          class="drill-tap"
          data-act="next"
          aria-hidden="true"
          onclick={() => app.run.next()}
        ></div>{/if}{/key}{/if}{/if}

<style>
  /* the top row (DESIGN 22.4): the round close button, the day's track (peach on surface 2), the count pill */
  .focus-top {
    display: flex;
    align-items: center;
    gap: var(--gap-xl);
    min-height: 48px;
  }
  .close-disc {
    background: var(--surface);
  }
  .meter {
    flex: 1;
    min-width: 40px;
    height: 10px;
    border-radius: var(--radius-pill);
    background: var(--surface-2);
    overflow: hidden;
  }
  .meter span {
    display: block;
    height: 100%;
    background: var(--peach);
    border-radius: inherit;
    transition: width 0.3s ease;
  }
  .run-meta {
    flex: none;
    margin: 0;
    padding: 6px 12px;
    border-radius: var(--radius-pill);
    background: var(--surface);
    font: 800 13px/1.2 var(--round);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  /* the badge is the prompt's folder tab, in the level's colour (--lvc), standing on the card below (its shape:
     base.css's folder tab); "I know this" sits at the row's right end */
  .ex-badges {
    display: flex;
    gap: var(--gap-m);
    align-items: flex-end;
    min-height: 48px;
    margin-bottom: calc(-1 * var(--gap-xl));
  }
  .ex-badges :global(.badge.lv) {
    flex: 0 1 auto;
    min-width: 0;
    min-height: 34px;
    padding-top: 7px;
    padding-bottom: 7px;
    --tab-bg: var(--lvc);
    --tab-pad: 16px;
    --tab-f: 0px; /* no band on the card: a plain tab, no fillet flaring the level's colour onto it */
    color: var(--ink);
    font: 800 14px/20px var(--round);
    letter-spacing: 0;
    white-space: normal;
  }
  .know-btn {
    flex: none;
    margin-left: auto;
    align-self: flex-start;
    display: flex;
    align-items: center;
    min-height: 48px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--accent);
    font: 800 var(--text-s) / 1.2 var(--round);
  }
  .know-btn > span {
    display: inline-flex;
    align-items: center;
    gap: var(--gap-xs);
    min-height: 36px;
    padding: 0 14px 0 10px;
    border-radius: var(--radius-pill);
    background: var(--surface);
  }
  .know-btn :global(svg) {
    width: 18px;
    height: 18px;
    stroke-width: 2.6;
  }
  .exercise {
    display: flex;
    flex-direction: column;
    gap: var(--gap-xl);
    min-width: 0;
  }
  .exercise.answered {
    pointer-events: none;
  }
  /* the bulb and the words of its sentence work under the sheet too (DESIGN 11.4, 18) */
  .exercise.answered :global(:is(.hint-btn, .tw)) {
    pointer-events: auto;
  }
  .actionbar {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 25;
    display: flex;
    gap: var(--gap-m);
    justify-content: center;
    padding: 10px var(--gutter-r) calc(env(safe-area-inset-bottom) + 14px) var(--gutter-l);
    background: var(--bg);
  }
  .actionbar .btn {
    flex: 1;
    max-width: 340px;
    min-height: 56px;
    font: 800 var(--text-l) / 1.2 var(--round);
  }
  .drill-tap {
    position: fixed;
    inset: 0;
    z-index: 30;
  }
  /* the close button stays above it: closing during the pause closes the run */
  :global(#view:has(.drill-tap)) .focus-top [data-act="close-run"] {
    position: relative;
    z-index: 31;
  }
</style>
