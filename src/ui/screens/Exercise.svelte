<script lang="ts">
  // The run's screen (app.js's viewExercise, runTop and badge): the day's line with the close button and the meter,
  // the badge with "I know this", the exercise of view.ex.screen with its bar, the feedback sheet, or after a drill's
  // right answer the layer over the screen whose tap goes on at once; the done screen when nothing is left. An
  // exercise is drawn anew when its `seq` changes, and in a sitting when the person asked changes (Decision 9): a new
  // one gets empty fields. The parts the run changes in place are read through the view (Decision 4).
  import type { Order, Tiles, Vowels } from "../../app/exercise.ts";
  import type { RunView } from "../../app/run.ts";
  import { untrack } from "svelte";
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

  // The answer field keeps the keyboard up where app.js draws the screen anew (its render ends with focusAnswer): a
  // new exercise or person, an answer, a sitting's right form shown, a note, a retry, an article picked. Not after a
  // light bulb (app.js opens a translation or the verb's hint without a render: the focus stays where it is).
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
  // changes, as app.js draws the whole screen anew: the meter's width transition never runs, as there
  const pct = (ex: number): number => Math.min(100, Math.round((ex / DAY_GOAL) * 100));
  // "check" waits for a letter (level 2), for every slot (levels 3 and 4), for every word (a sentence's level 2)
  const anyFilled = (v: Vowels): boolean => v.filled.some((x) => x != null);
  const full = (tl: Tiles): boolean => tl.used.every((x, i) => x !== null || tl.slots[i] !== null);
  const placedAll = (o: Order): boolean => !o.used.includes(null);
  // "don't know" and "check": with the answer app.js draws the screen anew, which leaves the focus on nothing (the
  // button turns off too), so Enter goes on from the sheet; "check" without the article only shows a toast and
  // keeps it. In a sitting "don't know" gives way to "next".
  function answer(cmd: () => void): void {
    cmd();
    if ($r?.fb) dropFocus();
  }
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
{#if $r}{#key $r.day.ex}<div class="focus-top">
      <button
        type="button"
        class="icon-btn"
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
        aria-valuenow={Math.min($r.day.ex, DAY_GOAL)}
      >
        <span style="width:{pct($r.day.ex)}%"></span>
      </div>
    </div>
    <p class="run-meta">{t("run.progress", { ex: $r.day.ex, learned: $r.day.learned })}</p>{/key}
  {#if $r.done}<Done view={$r} />{:else if $r.ex}{#key drawn($r)}<div class="ex-badges">
        {#if $r.badge}<LevelBadge badge={$r.badge} />{/if}{#if $r.canKnow}<button
            type="button"
            class="know-btn"
            data-act="know-now"
            onclick={() => app.run.knowNow()}
          >
            <Icon name="check" /><span>{t("ex.know")}</span>
          </button>{/if}
      </div>
      <div
        class="exercise{$r.fb ? ' answered' : ''}"
        data-level={$r.ex.level}
        data-screen={$r.ex.screen}
        data-id={$r.ex.id}
      >
        {#if $r.ex.screen === "0"}<Card view={$r} />{:else if $r.ex.screen === "1"}<Choice
            view={$r}
          />{:else if $r.ex.screen === "2"}<VowelsExercise
            view={$r}
          />{:else if $r.ex.screen === "3" || $r.ex.screen === "4"}<TilesExercise
            view={$r}
          />{:else if $r.ex.screen === "5"}<Gap view={$r} />{:else if $r.ex.screen === "5a"}<Recall
            view={$r}
          />{:else if $r.ex.screen === "fc"}<FormsChoice view={$r} />{:else if $r.ex.screen === "ft"}<FormsTyping
            view={$r}
          />{:else if $r.ex.screen === "fs"}<FormsGap view={$r} />{:else if $r.ex.screen === "art"}<ArticleExercise
            view={$r}
          />{:else if $r.ex.screen === "sc"}<SentenceChoice view={$r} />{:else if $r.ex.screen === "so"}<SentenceOrder
            view={$r}
          />{:else if $r.ex.screen === "sg"}<SentenceBlanks
            view={$r}
          />{:else if $r.ex.screen === "sh" || $r.ex.screen === "sw"}<SentenceTyping view={$r} />{/if}
      </div>
      {#if !$r.fb}{#if $r.ex.screen === "0"}<div class="actionbar">
            <button type="button" class="btn primary" data-act="card-next" onclick={() => app.run.cardNext()}>
              {t("next")}
            </button>
          </div>{:else if $r.ex.screen === "1"}<div class="actionbar">
            {@render dontKnow()}
          </div>{:else if $r.ex.screen === "2"}<div class="actionbar">
            {@render dontKnow()}<button
              type="button"
              class="btn primary"
              data-act="check-vowels"
              disabled={!anyFilled($r.ex.vowels)}
              onclick={() => answer(() => app.run.checkVowels())}
            >
              {t("check")}
            </button>
          </div>{:else if $r.ex.screen === "3" || $r.ex.screen === "4"}<div class="actionbar">
            {@render dontKnow()}<button
              type="button"
              class="btn primary"
              data-act="check-tiles"
              disabled={!full($r.ex.tiles)}
              onclick={() => answer(() => app.run.checkTiles())}
            >
              {t("check")}
            </button>
          </div>{:else if $r.ex.screen === "fc"}<div class="actionbar">
            {#if $r.ex.sit.shown}<button
                type="button"
                class="btn primary"
                data-act="sit-next"
                onclick={() => app.run.sitNext()}
              >
                {t("next")}
              </button>{:else}{@render dontKnow()}{/if}
          </div>{:else if $r.ex.screen === "art" || $r.ex.screen === "sc"}<div class="actionbar">
            {@render dontKnow()}
          </div>{:else if $r.ex.screen === "so"}<div class="actionbar">
            {@render dontKnow()}<button
              type="button"
              class="btn primary"
              data-act="check-order"
              disabled={!placedAll($r.ex.order)}
              onclick={() => answer(() => app.run.checkOrder())}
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
  .focus-top {
    display: flex;
    align-items: center;
    gap: var(--gap-xl);
    min-height: 44px;
  }
  .meter {
    flex: 1;
    height: 6px;
    border-radius: var(--radius-pill);
    background: var(--surface-2);
    overflow: hidden;
  }
  .meter span {
    display: block;
    height: 100%;
    background: var(--learned);
    border-radius: inherit;
    transition: width 0.3s ease;
  }
  .run-meta {
    margin: -8px 0 0 56px;
    font-size: var(--text-xs);
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .ex-badges {
    display: flex;
    gap: var(--gap-s);
    flex-wrap: wrap;
    align-items: center;
    min-height: 44px;
    margin: -6px 0 -8px;
  }
  .know-btn {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: var(--gap-xs);
    min-height: 44px;
    padding: 0 4px 0 10px;
    border: 0;
    background: none;
    color: var(--accent);
    font-weight: 600;
    font-size: var(--text-m);
  }
  .know-btn :global(svg) {
    width: 18px;
    height: 18px;
    stroke-width: 2.4;
  }
  .exercise {
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-width: 0;
  }
  .exercise.answered {
    pointer-events: none;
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
    padding: 10px var(--gutter-r) calc(env(safe-area-inset-bottom) + 10px) var(--gutter-l);
    background: color-mix(in srgb, var(--bg) 90%, transparent);
    -webkit-backdrop-filter: blur(18px);
    backdrop-filter: blur(18px);
    border-top: 0.5px solid var(--line);
  }
  .actionbar .btn {
    flex: 1;
    max-width: 340px;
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
