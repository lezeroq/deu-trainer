<script lang="ts">
  // The statistics screen: today's numbers with the accuracy, the last seven days by skill with the items missed
  // (DESIGN 24; Home's rows open it at their skill), the enabled sets by state, the streaks and the total
  // time, the calendar of the last weeks with the day picked in it, the active words by level. The calendar shows its
  // right end (this week) whenever the screen is drawn without a picked day; a picked day keeps its scroll, as the
  // squares stay in place.
  import { untrack } from "svelte";
  import type { StatsView } from "../../app/statistics.ts";
  import type { DayStats } from "../../domain/types.ts";
  import { drawn } from "../drawn.svelte.ts";
  import { dropFocus } from "../actions/focus.ts";
  import { useUi } from "../context.ts";
  import { fmtDay, fmtDuration, t } from "../i18n.svelte.ts";
  import ScreenHeader from "../parts/ScreenHeader.svelte";
  import StackBar from "../parts/StackBar.svelte";
  import { accuracyText, calendarNoteText, drillName, levelBarText, skillText, titleOf } from "../text.ts";

  const { app } = useUi();
  const s = app.stats.state;
  const shell = app.shell.state;

  // The screen drawn at set moments (drawn.svelte.ts): also when the voice comes or goes. The time grows with every tap
  // without a draw (today's square too, on its first tap; a day picked shows its time), so it is left out of the
  // content. The calendar goes to its end at each draw, unless a day is picked.
  const quietDay = (d: DayStats | null): DayStats | null =>
    d && Object.entries(d).some(([k, n]) => k !== "timeMs" && n) ? { ...d, timeMs: 0 } : null;
  const contentOf = (view: StatsView, voice: boolean): string =>
    JSON.stringify({
      ...view,
      today: { ...view.today, timeMs: 0 },
      totalMs: 0,
      calendar: view.calendar.map((w) => w.days.map((x) => x && (x.today ? x.day : `${x.day}:${x.shade}`))),
      selected: view.selected && { day: view.selected.day, stats: quietDay(view.selected.stats) },
      voice,
    });
  const screen = drawn(
    () => $s,
    () => contentOf($s, $shell.voice),
  );
  const v = $derived(screen.view);
  let scroller: HTMLDivElement | undefined = $state();
  $effect(() => {
    void screen.draws;
    if (scroller && !untrack(() => v.selected)) scroller.scrollLeft = scroller.scrollWidth;
  });

  const maxLv = $derived(Math.max(1, ...v.steps));
</script>

<ScreenHeader title={t("tab.stats")} />
<section class="group">
  <h2>{t("stats.today")}</h2>
  <div class="kpis inset five">
    <div><b>{fmtDuration(v.today.timeMs)}</b><span>{t("kpi.time")}</span></div>
    <div><b>{v.today.exercises}</b><span>{t("kpi.exercises")}</span></div>
    <div><b>{accuracyText(v.accuracy)}</b><span>{t("stats.accuracy")}</span></div>
    <div><b>{v.today.new}</b><span>{t("stats.new")}</span></div>
    <div><b>{v.today.learned}</b><span>{t("stats.learned")}</span></div>
  </div>
</section>
{#if v.skills.length}<section class="group week">
    <h2>{t("today.week")}</h2>
    {#each v.skills as sk (sk.id)}<div class="skill" id="skill-{sk.id}">
        <p class="label">{drillName(sk.id)} <span class="muted">{skillText(sk)}</span></p>
        {#if sk.missed.length}<p class="note">{t("today.missed", { n: sk.missed.length })}</p>
          <ul class="rows missed">
            {#each sk.missed as m (m.key)}<li>
                <span lang="de">{m.de}</span><span class="muted">{m.sub}</span>
              </li>{/each}
          </ul>{/if}
      </div>{/each}
  </section>{/if}
<section class="group">
  <h2>{t("stats.totals")}</h2>
  {#each v.sets as set (set.id)}<p class="label">
      {titleOf(set.title, set.id)} <span class="muted">{set.total}</span>
    </p>
    <StackBar counts={set.counts} />{/each}
  <div class="kpis inset">
    <div><b>{v.streaks.current}</b><span>{t("stats.streak")}</span></div>
    <div><b>{v.streaks.longest}</b><span>{t("stats.longest")}</span></div>
    <div><b>{fmtDuration(v.totalMs, true)}</b><span>{t("stats.totalTime")}</span></div>
  </div>
</section>
<section class="group">
  <h2>{t("stats.calendar")}</h2>
  <div class="cal-wrap">
    <div class="cal-days" aria-hidden="true">
      <span></span>{#each v.weekdays as d, i (i)}<span>{d ? fmtDay(d, { weekday: "short" }) : ""}</span>{/each}
    </div>
    <div class="cal-scroll" id="cal-scroll" bind:this={scroller}>
      <div class="cal-months" style:--weeks={v.calendar.length} aria-hidden="true">
        {#each v.months as m, i (i)}<span>{m ? fmtDay(m, { month: "short" }) : ""}</span>{/each}
      </div>
      <div class="cal" style:--weeks={v.calendar.length}>
        {#each v.calendar as w (w.monday)}{#each w.days as x, i (i)}{#if x}<button
                type="button"
                class="sq s{x.shade}{x.today ? ' today' : ''}{v.selected?.day === x.day ? ' sel' : ''}"
                data-act="cal"
                data-day={x.day}
                aria-label={fmtDay(x.day)}
                aria-pressed={v.selected?.day === x.day}
                aria-current={x.today ? "date" : undefined}
                onclick={() => {
                  app.stats.select(x.day);
                  dropFocus(); // the screen is drawn anew, at the same scroll
                }}
              ></button>{:else}<span class="sq none"></span>{/if}{/each}{/each}
      </div>
    </div>
  </div>
  <div class="cal-legend">
    <span>{t("less")}</span>{#each [0, 1, 2, 3, 4] as n (n)}<i class="sq s{n}"></i>{/each}<span>{t("more")}</span>
  </div>
  <p class="note" id="cal-sel" aria-live="polite">{calendarNoteText(v.selected)}</p>
</section>
<section class="group">
  <h2>{t("stats.levels")}</h2>
  <div class="bars">
    {#each v.steps as n, i (i)}<div class="bar">
        <b>{n}</b><span class="col"><i class="l{i}" style:height={`${((n / maxLv) * 100).toFixed(1)}%`}></i></span><em>
          {levelBarText(i)}
        </em>
      </div>{/each}
  </div>
  <p class="note">{t("stats.levels.note")}</p>
</section>

<style>
  /* a skill's block: Home's row scrolls it to the top, below the sticky header */
  .skill {
    scroll-margin-top: 96px;
  }
  .skill + .skill {
    margin-top: 12px;
  }
  .missed > li {
    min-height: 44px;
    font-weight: 700;
  }
  .missed .muted {
    min-width: 0;
    text-align: right;
    font-weight: 600;
  }
  .kpis.five {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .kpis.inset > div {
    background: var(--surface-2);
    box-shadow: none;
    border: 0;
  }
  .cal-wrap {
    display: flex;
    gap: var(--gap-s);
    min-width: 0;
  }
  .cal-days {
    display: grid;
    grid-template-rows: 16px repeat(7, 15px);
    row-gap: 3px;
    font-size: 10px;
    color: var(--muted);
    flex: none;
  }
  .cal-days span {
    line-height: 15px;
  }
  .cal-scroll {
    overflow-x: auto;
    min-width: 0;
    padding-bottom: 4px;
    scrollbar-width: thin;
  }
  .cal-months,
  .cal {
    display: grid;
    grid-template-columns: repeat(var(--weeks), 15px);
    column-gap: 3px;
  }
  .cal-months {
    height: 16px;
    margin-bottom: 3px;
    font-size: 10px;
    color: var(--muted);
  }
  .cal-months span {
    white-space: nowrap;
    overflow: visible;
  }
  .cal {
    grid-template-rows: repeat(7, 15px);
    grid-auto-flow: column;
    row-gap: 3px;
  }
  .sq {
    width: 15px;
    height: 15px;
    border-radius: 4px;
    border: 0;
    padding: 0;
    background: var(--g0);
    display: block;
  }
  .sq.none {
    background: none;
  }
  .sq.s1 {
    background: var(--g1);
  }
  .sq.s2 {
    background: var(--g2);
  }
  .sq.s3 {
    background: var(--g3);
  }
  .sq.s4 {
    background: var(--g4);
  }
  .sq.today {
    outline: 2px solid var(--ink);
    outline-offset: -1px;
  }
  .sq.sel {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  .cal-legend {
    display: flex;
    align-items: center;
    gap: var(--gap-xs);
    font-size: 12px;
    color: var(--muted);
  }
  .cal-legend .sq {
    width: 12px;
    height: 12px;
  }
  .cal-legend span:first-child {
    margin-right: 2px;
  }
  .cal-legend span:last-child {
    margin-left: 2px;
  }
  .bars {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: var(--gap-m);
    align-items: end;
  }
  .bar {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--gap-xs);
  }
  .bar b {
    font: 800 15px/1 var(--round);
    font-variant-numeric: tabular-nums;
  }
  /* a level's words: a column of the level's colour (DESIGN 22.2) on a surface-2 track, its top round */
  .bar .col {
    width: 100%;
    height: 96px;
    display: flex;
    align-items: flex-end;
    border-radius: 999px 999px 12px 12px;
    background: var(--surface-2);
    overflow: hidden;
  }
  .bar .col i {
    display: block;
    width: 100%;
    min-height: 4px;
    border-radius: 999px 999px 12px 12px;
  }
  .bar .l0 {
    background: var(--lv0);
  }
  .bar .l1 {
    background: var(--lv1);
  }
  .bar .l2 {
    background: var(--lv2);
  }
  .bar .l3 {
    background: var(--lv3);
  }
  .bar .l4 {
    background: var(--lv4);
  }
  .bar .l5 {
    background: var(--lv5);
  }
  .bar em {
    font: 700 12px/1 var(--round);
    font-style: normal;
    color: var(--muted);
  }
</style>
