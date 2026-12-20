// Home, the done screen and the Drills screen, as data: today's numbers, the queue, what can be started, the open drill
// topics, the enabled sets with their counts, the last seven days by skill and the practice offered (DESIGN 24). The views only read: the due words wake in the commands that show home
// (DESIGN 21.1). run.ts asks `homeOffers` and `doneOf` before it starts a run (commands are total).
import * as D from "../domain/drills.ts";
import * as E from "../domain/engine.ts";
import type { QueueSummary } from "../domain/engine.ts";
import * as SK from "../domain/skills.ts";
import * as ST from "../domain/stats.ts";
import type { DayStats, Title } from "../domain/types.ts";
import type { Counts } from "./catalog.ts";
import type { Ctx } from "./context.ts";
import type { Readable } from "./observable.ts";
import type { RunState } from "./run.ts";

export const RANDOM_MIN = 10; // learned words before home offers RANDOM (unless nothing else is left)
export const DAY_GOAL = 100; // the exercises of a day the run's meter fills up with (runTop)

// Home: `done` nothing is active and nothing is new (the done card instead of "learn"); `random` RANDOM is offered;
// `drills` the ids of the topics that can be started, in TOPICS order (the Drills button names them); `skills` the
// last seven days' accuracy by topic and the practice offered (DESIGN 24), the practice as its topic and size.
export interface HomeView {
  day: DayStats;
  queue: QueueSummary;
  done: boolean;
  random: boolean;
  drills: string[];
  sets: { id: string; title: Title; counts: Counts }[];
  skills: {
    rows: { id: string; attempts: number; correct: number; pct: number }[];
    practice: { id: string; n: number } | null;
  };
}

// The done screen (under the run's day line): `random` RANDOM is offered (anything learned); `relearned` RANDOM sent
// words back to learning in this run; `more` the first set that is off and still has new words, with their number.
export interface DoneView {
  queue: QueueSummary;
  random: boolean;
  relearned: boolean;
  drills: string[];
  more: { id: string; title: Title; n: number } | null;
}

// The Drills screen: each topic with the words it covers, the items last answered wrong, and whether it can start;
// `speak` the speaking cards checked today (its entry, DESIGN 23).
export interface DrillsView {
  topics: { id: string; words: number; missed: number; open: boolean }[];
  speak: number;
}

export interface Home {
  state: Readable<HomeView>;
  drills: Readable<DrillsView>;
}

type Reads = Pick<Ctx, "S" | "catalog" | "today" | "deps">;

// the queue now: the words put off (DESIGN 17) are out of it
const queue = (c: Reads): QueueSummary =>
  E.queueSummary(c.S.learn, c.catalog.order, c.today(), (id) => c.catalog.trackOf(id), c.deps.clock.now());
const learnedAll = (c: Reads): number => E.learnedIds(c.S.learn, c.catalog.order).length;
// The topics with their items over the enabled words (drillTopics).
const drillTopics = (c: Reads): ReturnType<typeof D.topicItems> =>
  D.topicItems(c.catalog.enabledWords, c.S.learn.progress);
// The topics the home and done screens offer: enough items (drillsButton).
const openDrills = (c: Reads): string[] =>
  drillTopics(c)
    .filter((x) => x.items.length >= D.DRILL_MIN)
    .map((x) => x.topic.id);

// Each topic over the last seven days (DESIGN 24): its first answers, right ones, accuracy and the items missed.
export const skillWeeks = (c: Reads): SK.SkillWeek[] =>
  drillTopics(c).map(({ topic, items }) => SK.weekOf(c.S.skills, topic, items, c.today()));
// Home's rows and the practice it offers; run.ts asks it before it starts the practice.
export const skillsToday = (c: Reads): SK.TodayView => SK.todayOf(skillWeeks(c));

// What home's buttons start: learn while something is active or new, RANDOM from RANDOM_MIN learned words or, when
// nothing else is left, with any.
export function homeOffers(c: Reads, q = queue(c)): { done: boolean; learn: boolean; random: boolean } {
  const done = q.active === 0 && q.fresh === 0;
  const n = learnedAll(c);
  return { done, learn: !done, random: n >= RANDOM_MIN || (done && n > 0) };
}

// The done screen of a run (viewDone).
export function doneOf(c: Reads, r: RunState): DoneView {
  const more = c.catalog.nextDisabledSet();
  return {
    queue: queue(c),
    random: learnedAll(c) > 0,
    relearned: !!r.relearned,
    drills: openDrills(c),
    more: more && { id: more.set.id, title: more.set.title, n: more.n },
  };
}

const skillsView = (v: SK.TodayView): HomeView["skills"] => ({
  rows: v.rows.map((w) => ({ id: w.id, attempts: w.attempts, correct: w.correct, pct: w.pct! })),
  practice: v.practice && { id: v.practice.id, n: v.practice.keys.length },
});

export function createHome(c: Ctx): Home {
  const { S, catalog, hub } = c;
  return {
    state: hub.view((): HomeView => {
      const q = queue(c);
      const offers = homeOffers(c, q);
      return {
        day: { ...(S.days[c.today()] || ST.emptyDay()) },
        queue: q,
        done: offers.done,
        random: offers.random,
        drills: openDrills(c),
        sets: catalog.enabledSets().map((e) => ({ id: e.id, title: e.title, counts: catalog.setCounts(e) })),
        skills: skillsView(skillsToday(c)),
      };
    }),
    drills: hub.view((): DrillsView => ({
      topics: drillTopics(c).map(({ topic, items }) => {
        const s = D.summary(items, S.drills[topic.id]);
        return { id: topic.id, words: s.words, missed: s.missed, open: s.open };
      }),
      speak: S.speak.days[c.today()]?.n ?? 0,
    })),
  };
}
