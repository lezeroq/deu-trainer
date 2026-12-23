// The speak screen (DESIGN 23), an entry of the Drills screen: the topics with their words, a card with its turn (the learner asks, or answers the AI's
// question), the AI's check, the history and the day counts. Independent of learning: nothing here touches `learn`,
// `days` or the queue. Every call to the AI goes through `ask` (ai.ts); leaving the card aborts it.
import type { Method } from "../data/keys.ts";
import type { Signal } from "../data/ports.ts";
import type { AiCode } from "../domain/ai.ts";
import { AiError } from "../domain/ai.ts";
import * as SP from "../domain/speak.ts";
import type { CardWord, Checked, DeRu, Entry, Mode, Topic } from "../domain/speak.ts";
import { askerOf, hasKey, lockedBy, unlockKeys } from "./ai.ts";
import type { KeysMsg } from "./ai.ts";
import type { AppState, Ctx } from "./context.ts";
import type { Readable } from "./observable.ts";

// A card on the screen: its topic, word and turn; the AI's question ("answer"); where it is: the learner writes, the
// AI is asked, the result is there, or the call failed (`error`: the question is asked again, or the text, edited or
// not, sent again); `mine` what was sent for the check; `stop` aborts the call running.
export interface CardState {
  topic: Topic;
  word: CardWord;
  mode: Mode;
  q: DeRu | null;
  step: "write" | "busy" | "done" | "error";
  error: { code: AiCode; retryAfter: number | null } | null;
  mine: string;
  result: Checked | null;
  stop: (() => void) | null;
}

// The tab's page: the topics, a card, the history, an entry of it (`entry` its id); `confirm` the question before
// clearing the history.
export interface SpeakState {
  page: "topics" | "card" | "history" | "entry";
  card: CardState | null;
  entry: string | null;
  confirm: boolean;
}

export const speakStart = (): SpeakState => ({ page: "topics", card: null, entry: null, confirm: false });

// Leaving the screen: the call running is aborted, the topics show.
export function closeSpeak(state: AppState): void {
  state.speak.card?.stop?.();
  state.speak = speakStart();
}

// `hasKey` a key is usable now; `locked` how the key, locked in the vault, opens (the screen's unlock), with the
// unlock's `busy` and failure (`msg`).
export interface SpeakView {
  page: SpeakState["page"];
  hasKey: boolean;
  locked: Method | null;
  busy: boolean;
  msg: KeysMsg | null;
  topics: readonly Topic[];
  days: { day: string; n: number; ok: number; wrong: number }[];
  count: number; // entries in the history
  card: Omit<CardState, "stop"> | null;
  history: (Entry & { topicDe: string })[] | null; // on the history page
  entry: (Entry & { topicDe: string }) | null; // on an entry's page
  confirm: boolean;
}

export interface SpeakScreen {
  state: Readable<SpeakView>;
  open(topic: string, word: string): void;
  random(): void;
  unlock(passphrase?: string): Promise<void>; // the vault; then a card of "You answer" gets its question
  check(text: string): Promise<void>;
  retry(text: string): Promise<void>; // after a failure: the question again, or the check of the field's text
  next(): void; // "Следующая карточка": a random card
  back(): void; // the back pill: card or history to the topics, an entry to the history
  openHistory(): void;
  openEntry(id: string): void;
  deleteEntry(id: string): void;
  askClear(): void;
  cancelClear(): void;
  clear(stats: boolean): void; // the history, and with `stats` the day counts too
}

export function createSpeak(c: Ctx): SpeakScreen {
  const { S, state, hub, deps } = c;
  const ask = askerOf(c);
  const topics = deps.cards.topics;
  const shown = (): boolean => !state.run && state.tab === "speak";
  const topicDe = (id: string): string => topics.find((t) => t.id === id)?.de ?? id;
  const withTopic = (e: Entry) => ({ ...e, topicDe: topicDe(e.topic) });

  const view = hub.view((): SpeakView => {
    const sp = state.speak;
    const k = sp.card;
    const card = k && {
      topic: k.topic,
      word: k.word,
      mode: k.mode,
      q: k.q,
      step: k.step,
      error: k.error,
      mine: k.mine,
      result: k.result,
    };
    const entry = sp.page === "entry" ? S.speak.history.find((e) => e.id === sp.entry) : undefined;
    return {
      page: sp.page,
      hasKey: hasKey(c),
      locked: lockedBy(c),
      busy: state.aiKeys.busy,
      msg: state.aiKeys.msg,
      topics,
      days: SP.shownDays(S.speak.days),
      count: S.speak.history.length,
      card,
      history: sp.page === "history" ? S.speak.history.map(withTopic) : null,
      entry: entry ? withTopic(entry) : null,
      confirm: sp.confirm,
    };
  });

  // The AI's call for `card`: running, then its value, or the failure on the card. Null when the card is gone
  // meanwhile (left, another card) or the call was aborted.
  async function call<T>(card: CardState, run: (signal: Signal) => Promise<T>) {
    const ctl = deps.abort();
    card.step = "busy";
    card.error = null;
    card.stop = () => ctl.abort();
    hub.changed();
    try {
      return await run(ctl.signal);
    } catch (e) {
      const err = e instanceof AiError ? e : new AiError("ai.net");
      if (state.speak.card !== card || err.code === "ai.aborted") return null;
      card.step = "error";
      card.error = { code: err.code, retryAfter: err.retryAfter };
      hub.changed();
      return null;
    } finally {
      card.stop = null;
    }
  }

  async function question(card: CardState): Promise<void> {
    const q = await call(card, (signal) => ask(SP.questionTask(card.topic, card.word.w), signal));
    if (!q || state.speak.card !== card) return;
    card.q = q;
    card.step = "write";
    hub.changed();
  }

  async function checkMine(card: CardState): Promise<void> {
    const task =
      card.mode === "ask"
        ? SP.askCheckTask(card.topic, card.word.w, card.mine)
        : SP.answerCheckTask(card.topic, card.word.w, card.q!, card.mine);
    const result = await call(card, (signal) => ask(task, signal));
    if (!result || state.speak.card !== card) return;
    card.result = result;
    card.step = "done";
    const at = deps.realClock.now();
    SP.addEntry(
      S.speak,
      {
        id: `${at.toString(36)}-${S.speak.turn}`,
        at,
        topic: card.topic.id,
        word: card.word.w,
        mode: card.mode,
        ...(card.q ? { q: card.q } : {}),
        mine: card.mine,
        result,
      },
      c.today(),
    );
    c.save("speak");
    hub.changed();
  }

  function open(topic: Topic, word: CardWord): void {
    closeSpeak(state);
    const card: CardState = {
      topic,
      word,
      mode: SP.modeOf(S.speak.turn),
      q: null,
      step: "write",
      error: null,
      mine: "",
      result: null,
      stop: null,
    };
    state.speak = { ...speakStart(), page: "card", card };
    if (card.mode === "answer" && hasKey(c)) void question(card);
    else hub.changed();
  }

  // "Check": the field's text, also after a check that failed.
  async function check(text: string): Promise<void> {
    const card = state.speak.card;
    const mine = text.trim().replace(/\s+/g, " ");
    if (!shown() || !card || (card.step !== "write" && card.step !== "error") || !mine || !hasKey(c)) return;
    if (card.mode === "answer" && !card.q) return;
    card.mine = mine;
    await checkMine(card);
  }

  // the card just done: the one on the screen, else the history's newest
  function random(): void {
    const now = state.speak.card;
    const last = now ? { topic: now.topic.id, word: now.word.w } : (S.speak.history[0] ?? null);
    const pick = SP.nextCard(deps.cards, S.speak.history, last, deps.rng);
    if (pick) open(pick.topic, pick.word);
  }

  return {
    state: view,
    open(topicId, w) {
      const topic = topics.find((t) => t.id === topicId);
      const word = topic?.words.find((x) => x.w === w);
      if (shown() && topic && word) open(topic, word);
    },
    random() {
      if (shown()) random();
    },
    async unlock(passphrase) {
      if (!shown() || !(await unlockKeys(c, passphrase))) return;
      const card = state.speak.card;
      if (shown() && card?.mode === "answer" && !card.q && card.step === "write" && hasKey(c)) await question(card);
    },
    check,
    async retry(text) {
      const card = state.speak.card;
      if (!shown() || !card || card.step !== "error") return;
      return card.mode === "answer" && !card.q ? question(card) : check(text);
    },
    next() {
      if (shown() && state.speak.card?.step === "done") random();
    },
    back() {
      if (!shown()) return;
      const page = state.speak.page;
      if (page === "entry") state.speak = { ...speakStart(), page: "history" };
      else closeSpeak(state);
      hub.changed();
    },
    openHistory() {
      if (!shown()) return;
      closeSpeak(state);
      state.speak.page = "history";
      hub.changed();
    },
    openEntry(id) {
      if (!shown() || state.speak.page !== "history" || !S.speak.history.some((e) => e.id === id)) return;
      state.speak = { ...speakStart(), page: "entry", entry: id };
      hub.changed();
    },
    deleteEntry(id) {
      const page = state.speak.page;
      if (!shown() || (page !== "history" && page !== "entry")) return;
      S.speak.history = S.speak.history.filter((e) => e.id !== id);
      if (page === "entry") state.speak = { ...speakStart(), page: "history" };
      c.save("speak");
      hub.changed();
    },
    askClear() {
      if (!shown() || state.speak.page !== "history") return;
      state.speak.confirm = !state.speak.confirm;
      hub.changed();
    },
    cancelClear() {
      if (!state.speak.confirm) return;
      state.speak.confirm = false;
      hub.changed();
    },
    clear(stats) {
      if (!shown() || !state.speak.confirm) return;
      S.speak.history = [];
      if (stats) S.speak.days = {};
      state.speak.confirm = false;
      c.save("speak");
      hub.changed();
    },
  };
}
