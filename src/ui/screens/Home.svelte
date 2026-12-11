<script lang="ts">
  // Home: the header with today's numbers as pills, "learn" or the done card, RANDOM, the drills, each enabled set with
  // its learned words, the six levels as arches, the queue (DESIGN 22.4). The cards with a title are folder cards whose
  // tabs alternate, left and right.
  import { drawn } from "../drawn.svelte.ts";
  import { goTab } from "../actions/nav.ts";
  import { useUi } from "../context.ts";
  import { fmtDuration, t } from "../i18n.svelte.ts";
  import Icon from "../parts/Icon.svelte";
  import ScreenHeader from "../parts/ScreenHeader.svelte";
  import StackBar from "../parts/StackBar.svelte";
  import { drillName, learnedOf, titleOf } from "../text.ts";

  const { app } = useUi();
  const s = app.home.state;
  // The screen drawn at set moments (drawn.svelte.ts): today's time grows with every tap that draws nothing, so it is
  // left out of the content and read when the screen is drawn.
  const screen = drawn(
    () => $s,
    () => JSON.stringify({ ...$s, day: { ...$s.day, ms: 0 } }),
  );
  const v = $derived(screen.view);
  // the folder cards' tabs, left and right in turn: the sets, the levels, the queue
  const side = (k: number): string => (k % 2 ? "right" : "");
  // an arch's height follows its count: 44 px (room for the number) to 96 px for the largest
  const top = $derived(Math.max(1, ...v.queue.steps));
  const arch = (n: number): string => `${44 + Math.round((n / top) * 52)}px`;
</script>

<ScreenHeader title={t("tab.learn")}>
  <div class="kpis">
    <div><b>{fmtDuration(v.day.ms)}</b><span class="vh">{t("kpi.time")}</span></div>
    <div>
      <b>{v.day.ex}</b>
      <span aria-hidden="true">{t("kpi.exercises.short")}</span><span class="vh">{t("kpi.exercises")}</span>
    </div>
    <div>
      <b>{v.day.learned}</b>
      <span aria-hidden="true">{t("kpi.learnedToday.short")}</span><span class="vh">{t("kpi.learnedToday")}</span>
    </div>
  </div>
</ScreenHeader>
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
    class="learn"
    data-act="start"
    data-mode="learn"
    onclick={() => app.run.start("learn")}
  >
    <span class="learn-pill">
      <span class="learn-t">{t("home.learn")}</span><small>
        {t("home.learn.sub", { active: v.queue.active, fresh: v.queue.fresh })}
      </small>
    </span>
    <span class="learn-disc">
      <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M7 4.5v15l12-7.5z" /></svg>
    </span>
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
{#each v.sets as set, k (set.id)}<section class="card folder set-card {side(k)}">
    <h2>{titleOf(set.title, set.id)}</h2>
    <p class="muted small">{learnedOf(set.counts)}</p>
    <StackBar counts={set.counts} legend={false} />
  </section>{/each}
<section class="card folder lv-card {side(v.sets.length)}">
  <h2>{t("q.learning")} · {v.queue.active}</h2>
  <ul class="lvls" aria-label={t("q.levels")}>
    {#each v.queue.steps as n, i (i)}<li>
        <b class="arch a{i}" style:height={arch(n)}>{n}</b>
        <span class="lv-name">{i === 0 ? `${t("home.lv")} ` : ""}<span class="lvl">{i}</span></span>
      </li>{/each}
  </ul>
</section>
<section class="card folder queue {side(v.sets.length + 1)}">
  <h2>{t("home.queue")}</h2>
  <ul class="rows qrows">
    <li><span>{t("q.due")}</span><b class:due={v.queue.due > 0}>{v.queue.due}</b></li>
    <li><span>{t("q.new")}</span><b>{v.queue.fresh}</b></li>
    <li><span>{t("q.resting")}</span><b>{v.queue.resting}</b></li>
    <li><span>{t("q.learned")}</span><b class="good">{v.queue.learned}</b></li>
    <li><span>{t("q.mastered")}</span><b>{v.queue.mastered}</b></li>
  </ul>
</section>

<style>
  /* today's numbers: pills of the page's colour on the band */
  .kpis {
    display: flex;
    flex-wrap: wrap;
    gap: var(--gap-m);
  }
  .kpis > div {
    display: block;
    padding: 9px 14px;
    border-radius: var(--radius-pill);
    background: var(--bg);
    color: var(--ink);
    font: 800 var(--text-s)/1.2 var(--round);
    white-space: nowrap;
  }
  .kpis b,
  .kpis span {
    font: inherit;
    color: inherit;
  }
  /* "learn": the sage pill with its line, the peach play disc on its right end, cut out by a ring of the page colour */
  .learn {
    position: relative;
    display: block;
    width: 100%;
    height: 84px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--accent-ink);
    text-align: left;
  }
  .learn:active {
    transform: scale(0.985);
  }
  .learn-pill {
    position: absolute;
    top: 10px;
    left: 0;
    right: 40px;
    height: 64px;
    display: flex;
    flex-direction: column;
    justify-content: center;
    padding: 0 52px 0 24px;
    border-radius: 32px;
    background: var(--accent);
  }
  .learn-t {
    font: 800 21px/1.2 var(--round);
  }
  .learn small {
    overflow: hidden;
    color: var(--accent-soft);
    font: 700 13px/1.3 var(--round);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .learn-disc {
    position: absolute;
    top: 0;
    right: 0;
    width: 84px;
    height: 84px;
    display: grid;
    place-items: center;
    border: 6px solid var(--bg);
    border-radius: 50%;
    background: var(--peach);
    color: var(--peach-ink);
  }
  .learn-disc svg {
    fill: currentColor;
  }
  .set-card .small {
    margin-bottom: 10px;
  }
  /* the levels: an arch per level, the count inside, "ур. 0 … 5" under them */
  .lvls {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    align-items: end;
    gap: var(--gap-m);
  }
  .lvls li {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: var(--gap-m);
    min-width: 0;
  }
  .arch {
    display: flex;
    justify-content: center;
    padding-top: 12px;
    border-radius: 999px 999px 12px 12px;
    color: var(--ink);
    font: 800 17px/1 var(--round);
    font-variant-numeric: tabular-nums;
  }
  .a0 {
    background: var(--lv0);
  }
  .a1 {
    background: var(--lv1);
  }
  .a2 {
    background: var(--lv2);
  }
  .a3 {
    background: var(--lv3);
  }
  .a4 {
    background: var(--lv4);
  }
  .a5 {
    background: var(--lv5);
  }
  .lv-name {
    color: var(--muted);
    font: 700 12px/1.2 var(--round);
    text-align: center;
    white-space: nowrap;
  }
  /* the queue: two columns of rows; due reviews, when there are any, a peach pill */
  .qrows {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    column-gap: 20px;
  }
  .qrows > li {
    min-height: 54px;
  }
  .qrows > li:nth-child(2) {
    border-top: 0;
  }
  .qrows span {
    min-width: 0;
    font: 700 var(--text-m)/1.25 var(--round);
  }
  .qrows .due {
    min-width: 40px;
    height: 32px;
    display: grid;
    place-items: center;
    padding: 0 10px;
    border-radius: var(--radius-pill);
    background: var(--peach);
    color: var(--due-ink);
  }
  .qrows .good {
    color: var(--ok);
  }
  .done-card .btn.small {
    margin-top: 8px;
  }
</style>
