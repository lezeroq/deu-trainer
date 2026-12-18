// The statistics screen, as data: today's numbers with the accuracy, the enabled sets by state, the streaks, the total
// time, the last seven days by skill (DESIGN 24), the calendar of CAL_WEEKS weeks with its month and weekday labels as days (ui formats them), the day picked in
// the calendar, and the active words by level. The view only reads: the due words wake in the commands that show the
// statistics (DESIGN 21.1).
import * as E from "../domain/engine.ts";
import * as F from "../domain/forms.ts";
import * as ST from "../domain/stats.ts";
import type { CalendarWeek } from "../domain/stats.ts";
import type { DayStats, Title } from "../domain/types.ts";
import type { Counts } from "./catalog.ts";
import type { Ctx } from "./context.ts";
import { skillWeeks } from "./home.ts";
import type { Readable } from "./observable.ts";

// `accuracy` today's right answers in percent, null without an exercise; `months[i]` the day whose month labels week
// `i` (its first day of a month, else for week 0 its first day); `weekdays` the days (of the week of 2024-01-01, a
// Monday) whose weekday labels a row, every other row; `selected` the picked day with its numbers, if it has any;
// `steps` the active words in the six level buckets.
export interface StatsView {
  today: DayStats;
  accuracy: number | null;
  sets: { id: string; title: Title; total: number; counts: Counts }[];
  streaks: { current: number; longest: number };
  totalMs: number;
  calendar: CalendarWeek[];
  months: (string | null)[];
  weekdays: (string | null)[];
  selected: { day: string; stats: DayStats | null } | null;
  steps: number[];
  skills: SkillStat[];
}

// A skill over the last seven days (DESIGN 24), shown once it has an answer: first answers, right ones, the accuracy
// once Home shows it (else null: the counts only), and the items missed, the most recent first: the article with its
// gloss, or the form with its verb.
export interface SkillStat {
  id: string;
  attempts: number;
  correct: number;
  pct: number | null;
  missed: { key: string; id: string; de: string; sub: string }[];
}

export interface Statistics {
  state: Readable<StatsView>;
  select(day: string): void; // cal: a square of the calendar tapped
}

const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6].map((i) => (i % 2 === 0 ? E.addDays("2024-01-01", i) : null));

export function createStatistics(c: Ctx): Statistics {
  const { S, state, catalog, hub } = c;

  const view = hub.view((): StatsView => {
    const td = c.today();
    const d = S.days[td] || ST.emptyDay();
    const calendar = ST.calendar(S.days, td);
    const sel = state.calSel;
    const sd = sel ? S.days[sel] : undefined;
    return {
      today: { ...d },
      accuracy: d.exercises ? Math.round((d.ok / d.exercises) * 100) : null,
      sets: catalog.enabledSets().map((e) => {
        const counts = catalog.setCounts(e);
        return { id: e.id, title: e.title, total: counts.total, counts };
      }),
      streaks: ST.streaks(S.days, td),
      totalMs: ST.totals(S.days).timeMs,
      calendar,
      months: calendar.map((w, i) => {
        const first = w.days.find((x) => x && x.day.endsWith("-01")) || (i === 0 ? w.days[0] : null);
        return first ? first.day : null;
      }),
      weekdays: [...WEEKDAYS],
      selected: sel ? { day: sel, stats: sd ? { ...sd } : null } : null,
      steps: E.queueSummary(S.learn, catalog.order, td, (id) => catalog.trackOf(id), c.deps.clock.now()).steps,
      skills: skillWeeks(c)
        .filter((w) => w.attempts > 0)
        .map((w) => ({
          id: w.id,
          attempts: w.attempts,
          correct: w.correct,
          pct: w.pct,
          missed: w.missed.map((it) => {
            const word = catalog.word(it.id)!; // an item is an enabled word
            const form = it.slot ? (F.isPast(word) ? word.pret : word.conj)?.[it.slot] : null;
            return form
              ? { key: it.key, id: it.id, de: `${it.slot} ${form}`, sub: F.headOf(word) }
              : { key: it.key, id: it.id, de: F.headOf(word), sub: word.ru };
          }),
        })),
    };
  });

  return {
    state: view,
    // The squares are on the statistics screen: one per day of the calendar up to today.
    select(day) {
      if (state.run || state.tab !== "stats") return;
      if (!ST.calendar(S.days, c.today()).some((w) => w.days.some((x) => x?.day === day))) return;
      state.calSel = day;
      hub.changed();
    },
  };
}
