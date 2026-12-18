<script lang="ts">
  // The done screen of a run: nothing is left for today; RANDOM, the drills, the next set that is off, the Sets screen
  // and home. After Home's practice (DESIGN 24) its summary: right the first time, fixed on retry; another round, home.
  import type { RunView } from "../../app/run.ts";
  import { goTab, showTab } from "../actions/nav.ts";
  import { useUi } from "../context.ts";
  import { t, tn } from "../i18n.svelte.ts";
  import Icon from "../parts/Icon.svelte";
  import { drillsLine, practiceName, titleOf } from "../text.ts";

  interface Props {
    view: RunView;
  }

  let { view }: Props = $props();
  const { app } = useUi();
  // the set offered, switched on: the run starts again in learn
  const setOn = (v: RunView): void => {
    const more = v.doneView?.more;
    if (more) void app.run.setOn(more.id);
  };
  // the run ends on the Sets screen, which the address bar follows
  const openSets = (): void => {
    app.run.openSets();
    showTab("sets");
  };
</script>

{#if view.practice}<section class="card summary-card practice-done">
    <div class="done-mark"><Icon name="check" /></div>
    <h2>{t("practice.done")}</h2>
    <p class="muted">{practiceName(view.practice.topic)}</p>
    <ul class="rows tally">
      <li><span>{t("practice.first")}</span><b>{view.practice.first}</b></li>
      <li><span>{t("practice.fixed")}</span><b>{view.practice.fixed}</b></li>
    </ul>
  </section>
  <div class="stack">
    <button type="button" class="btn primary big" data-act="practice-again" onclick={() => app.run.practiceAgain()}>
      <Icon name="again" /><span>{t("practice.again")}</span>
    </button>
    <button type="button" class="btn" data-act="close-run" onclick={() => app.run.close()}>{t("done.home")}</button>
  </div>{/if}
{#if view.doneView}<section class="card summary-card done-screen">
    <div class="done-mark"><Icon name="check" /></div>
    <h2>{t("done.title")}</h2>
    <p class="muted">
      {t("done.body", { resting: view.doneView.queue.resting, tomorrow: view.doneView.queue.tomorrow })}
    </p>
    {#if view.doneView.relearned}<p class="fb-note warn">{t("done.relearn")}</p>{/if}
  </section>
  <div class="stack">
    {#if view.doneView.random}<p class="note">{t("done.random")}</p>
      <button
        type="button"
        class="btn primary big"
        data-act="start"
        data-mode="random"
        onclick={() => app.run.start("random")}
      >
        <Icon name="shuffle" /><span>{t("home.random")}</span>
      </button>{/if}
    <button type="button" class="btn big" data-act="go" data-tab="drills" onclick={() => goTab(app, "drills")}>
      <Icon name="drill" /><span>{t("drills.title")}</span><small>{drillsLine(view.doneView.drills)}</small>
    </button>
    {#if view.doneView.more}<p class="note">
        {t("done.set", {
          title: titleOf(view.doneView.more.title, view.doneView.more.id),
          words: tn("words", view.doneView.more.n),
        })}
      </p>
      <button type="button" class="btn" data-act="set-on" data-set={view.doneView.more.id} onclick={() => setOn(view)}>
        {t("done.set.on", { title: titleOf(view.doneView.more.title, view.doneView.more.id) })}
      </button>{/if}
    <button type="button" class="btn" data-act="open-sets" onclick={openSets}>{t("home.sets")}</button>
    <button type="button" class="btn" data-act="close-run" onclick={() => app.run.close()}>{t("done.home")}</button>
  </div>{/if}

<style>
  /* the day done: a plain card with the round ok mark and the title big; the ways on as full-width pills */
  .summary-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: var(--gap-l);
    padding: 28px 20px 24px;
    border-radius: 30px;
  }
  .summary-card h2 {
    margin: 0;
    font: 800 28px/1.2 var(--round);
  }
  .summary-card .done-mark {
    width: 64px;
    height: 64px;
  }
  .summary-card .done-mark :global(svg) {
    width: 34px;
    height: 34px;
    stroke-width: 2.8;
  }
  .tally {
    align-self: stretch;
    text-align: left;
  }
  .stack > .btn:not(.big) {
    min-height: 56px;
    font: 800 var(--text-l) / 1.2 var(--round);
  }
</style>
