<script lang="ts">
  // Home (app.js's viewHome): today's numbers, "learn" or the done card, RANDOM, the drills, each enabled set with
  // its learned words, the queue with the six levels.
  import { drawn } from "../actions/drawn.svelte.ts";
  import { goTab } from "../actions/nav.ts";
  import { useUi } from "../context.ts";
  import { fmtDuration, t } from "../i18n.svelte.ts";
  import Icon from "../parts/Icon.svelte";
  import StackBar from "../parts/StackBar.svelte";
  import { drillName, learnedOf, titleOf } from "../text.ts";

  const { app } = useUi();
  const s = app.home.state;
  // The screen as app.js drew it (actions/drawn): today's time grows with every tap that draws nothing, so it is
  // left out of the content and read when the screen is drawn.
  const screen = drawn(
    () => $s,
    () => JSON.stringify({ ...$s, day: { ...$s.day, ms: 0 } }),
  );
  const v = $derived(screen.view);
</script>

<section class="kpis">
  <div><b>{fmtDuration(v.day.ms)}</b><span>{t("kpi.time")}</span></div>
  <div><b>{v.day.ex}</b><span>{t("kpi.exercises")}</span></div>
  <div><b>{v.day.learned}</b><span>{t("kpi.learnedToday")}</span></div>
</section>
{#if v.done}<section class="card done-card">
    <div class="done-mark"><Icon name="check" /></div>
    <div>
      <h2>{t("done.title")}</h2>
      <p class="muted">
        {t("done.body", { resting: v.queue.resting, tomorrow: v.queue.tomorrow })}
      </p>
      <button type="button" class="btn small" data-act="go" data-tab="sets" onclick={() => goTab(app, "sets")}>
        {t("home.sets")}
      </button>
    </div>
  </section>{:else}<button
    type="button"
    class="btn primary big"
    data-act="start"
    data-mode="learn"
    onclick={() => app.run.start("learn")}
  >
    <span>{t("home.learn")}</span><small>
      {t("home.learn.sub", { active: v.queue.active, fresh: v.queue.fresh })}
    </small>
  </button>{/if}
{#if v.random}<button
    type="button"
    class="btn big"
    data-act="start"
    data-mode="random"
    onclick={() => app.run.start("random")}
  >
    <Icon name="shuffle" /><span>{t("home.random")}</span><small>{t("home.random.sub")}</small>
  </button>{:else}<p class="note center">{t("home.random.locked")}</p>{/if}
{#if v.drills.length}<button
    type="button"
    class="btn big"
    data-act="go"
    data-tab="drills"
    onclick={() => goTab(app, "drills")}
  >
    <Icon name="drill" /><span>{t("drills.title")}</span><small>{v.drills.map(drillName).join(" · ")}</small>
  </button>{/if}
{#each v.sets as set (set.id)}<section class="card set-card">
    <div class="pc-top">
      <h2>{titleOf(set.title, set.id)}</h2>
      <span class="muted small">{learnedOf(set.counts)}</span>
    </div>
    <StackBar counts={set.counts} legend={false} />
  </section>{/each}
<section class="card queue">
  <div class="pc-top"><h2>{t("home.queue")}</h2></div>
  <ul class="qrows">
    <li><span>{t("q.new")}</span><b>{v.queue.fresh}</b></li>
    <li><span>{t("q.learning")}</span><b>{v.queue.active}</b></li>
    <li class="sub">
      <ul class="lvls" aria-label={t("q.levels")}>
        {#each v.queue.steps as n, i (i)}<li><span class="lvl">{i}</span><b>{n}</b></li>{/each}
      </ul>
    </li>
    <li><span>{t("q.due")}</span><b>{v.queue.due}</b></li>
    <li><span>{t("q.resting")}</span><b>{v.queue.resting}</b></li>
    <li><span>{t("q.learned")}</span><b>{v.queue.learned}</b></li>
    <li><span>{t("q.mastered")}</span><b>{v.queue.mastered}</b></li>
  </ul>
</section>

<style>
  .pc-top {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: var(--gap-m);
    flex-wrap: wrap;
    margin-bottom: 8px;
  }
  .pc-top h2 {
    margin: 0;
  }
  .set-card {
    padding: 14px 16px;
  }
  .set-card h2 {
    font-size: var(--text-body);
  }
  .qrows {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .qrows > li {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--gap-l);
    min-height: 38px;
    border-top: 0.5px solid var(--line);
  }
  .qrows > li:first-child {
    border-top: 0;
  }
  .qrows b {
    font: 700 17px/1 var(--round);
    font-variant-numeric: tabular-nums;
  }
  .qrows > li.sub {
    border-top: 0;
    min-height: 0;
    padding-bottom: 8px;
  }
  .lvls {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: var(--gap-s);
    width: 100%;
  }
  .lvls li {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 6px 0;
    border-radius: 10px;
    background: var(--surface-2);
  }
  .lvls .lvl {
    font: 600 11px/1 var(--mono);
    color: var(--muted);
  }
  .lvls b {
    font-size: 16px;
    margin-top: 3px;
  }
  .done-card .btn.small {
    margin-top: 8px;
  }
</style>
