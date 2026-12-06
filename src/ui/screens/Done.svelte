<script lang="ts">
  // The done screen of a run (app.js's viewDone, under the run's day line): nothing is left for today; RANDOM, the
  // drills, the next set that is off, the Sets screen and home.
  import type { RunView } from "../../app/run.ts";
  import { goTab, showTab } from "../actions/nav.ts";
  import { useUi } from "../context.ts";
  import { t, tn } from "../i18n.svelte.ts";
  import Icon from "../parts/Icon.svelte";
  import { drillName, titleOf } from "../text.ts";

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
    {#if view.doneView.drills.length}<button
        type="button"
        class="btn big"
        data-act="go"
        data-tab="drills"
        onclick={() => goTab(app, "drills")}
      >
        <Icon name="drill" /><span>{t("drills.title")}</span><small>
          {view.doneView.drills.map(drillName).join(" · ")}
        </small>
      </button>{/if}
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
  .summary-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: var(--gap-l);
    padding: 24px 16px;
  }
  .summary-card .done-mark {
    width: 56px;
    height: 56px;
  }
  .summary-card .done-mark :global(svg) {
    width: 32px;
    height: 32px;
  }
</style>
