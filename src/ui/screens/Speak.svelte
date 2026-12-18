<script lang="ts">
  // The speak screen (DESIGN 23), reached from Drills: the topics with their words and a random card, the day counts and the way to the
  // history; a card (the turn, the AI's question on "You answer", the field, the check and its result); the history
  // newest first with its clearing question; one entry of it. Without an AI key a line leads to Settings, and so does
  // one for a key not yet protected; a key locked in the vault shows its unlock (DESIGN 23.6).
  import { goTab } from "../actions/nav.ts";
  import { useUi } from "../context.ts";
  import { fmtDay, t } from "../i18n.svelte.ts";
  import Confirm from "../parts/Confirm.svelte";
  import Icon from "../parts/Icon.svelte";
  import KeysUnlock from "../parts/KeysUnlock.svelte";
  import ScreenHeader from "../parts/ScreenHeader.svelte";
  import SpeakResult from "../parts/SpeakResult.svelte";
  import TapText from "../parts/TapText.svelte";
  import { aiErrorText, atText } from "../text.ts";

  const { app } = useUi();
  const s = app.speak.state;
  const back = { act: "speak-back", go: () => app.speak.back() };
  let text = $state("");
  // a new card starts with an empty field
  const cardKey = $derived($s.card ? `${$s.card.topic.id}/${$s.card.word.w}` : "");
  $effect(() => {
    void cardKey;
    text = "";
  });

  const pct = (ok: number, n: number): string => `${Math.round((ok / n) * 100)}%`;

  function onsubmit(e: SubmitEvent): void {
    e.preventDefault();
    void app.speak.check(text);
  }
</script>

{#if $s.page === "card" && $s.card}{@const k = $s.card}
  <ScreenHeader title={k.topic.de} {back} />
  <div class="stack speak-card">
    <section class="card">
      <p class="turn">{k.mode === "ask" ? t("speak.turn.ask") : t("speak.turn.answer")}</p>
      <p class="word" lang="de">{k.word.w}</p>
      <p class="note">{k.word.ru}</p>
      {#if k.mode === "ask"}<p>{t("speak.ask", { word: k.word.w })}</p>{:else if k.q}<p class="q">
          <TapText text={k.q.de} gl={k.q.gl} />
        </p>
        <p class="note">{k.q.ru}</p>{:else if k.step === "busy"}<p class="note" role="status">
          {t("speak.asking")}
        </p>{/if}
    </section>
    {#if $s.locked}<KeysUnlock
        method={$s.locked}
        busy={$s.busy}
        msg={$s.msg}
        onunlock={(p) => void app.speak.unlock(p)}
      />{:else if !$s.hasKey}<p class="note" data-hook="speak-no-key">
        {t("speak.noKey")}
        <button type="button" class="linkish" data-act="go" data-tab="settings" onclick={() => goTab(app, "settings")}>
          {t("speak.toSettings")}
        </button>
      </p>{:else if k.step !== "done" && (k.mode === "ask" || k.q)}<form class="stack" autocomplete="off" {onsubmit}>
        <textarea
          class="answer speak-in"
          lang="de"
          rows="3"
          aria-label={k.mode === "ask" ? t("speak.turn.ask") : t("speak.turn.answer")}
          autocapitalize="sentences"
          autocomplete="off"
          spellcheck="false"
          disabled={k.step === "busy"}
          bind:value={text}></textarea>
        <button
          type="submit"
          class="btn primary wide"
          data-act="speak-check"
          disabled={k.step !== "write" || !text.trim()}
        >
          {t("check")}
        </button>
      </form>{/if}
    {#if k.step === "busy" && (k.mode === "ask" || k.q)}<p class="note" role="status">{t("speak.checking")}</p>{/if}
    {#if k.step === "error" && k.error}<div class="confirm" role="alert">
        <p>{aiErrorText(k.error.code, k.error.retryAfter)}</p>
        <button type="button" class="btn" data-act="speak-retry" onclick={() => void app.speak.retry()}>
          {t("speak.retry")}
        </button>
      </div>{/if}
    {#if k.step === "done" && k.result}<SpeakResult result={k.result} mine={k.mine} />
      <button type="button" class="btn primary wide" data-act="speak-next" onclick={() => app.speak.next()}>
        {t("speak.next")}<Icon name="right" />
      </button>{/if}
  </div>
{:else if $s.page === "entry" && $s.entry}{@const e = $s.entry}
  <ScreenHeader title={e.topicDe} {back} />
  <div class="stack">
    <section class="card">
      <p class="turn">{e.mode === "ask" ? t("speak.turn.ask") : t("speak.turn.answer")} · {atText(e.at)}</p>
      <p class="word" lang="de">{e.word}</p>
      {#if e.q}<p class="q"><TapText text={e.q.de} gl={e.q.gl} /></p>
        <p class="note">{e.q.ru}</p>{/if}
    </section>
    <SpeakResult result={e.result} mine={e.mine} />
    <button
      type="button"
      class="btn danger-outline"
      data-act="speak-delete"
      onclick={() => app.speak.deleteEntry(e.id)}
    >
      {t("speak.delete")}
    </button>
  </div>
{:else if $s.page === "history" && $s.history}
  <ScreenHeader title={t("speak.historyTitle")} {back} />
  <div class="stack">
    {#if $s.history.length}<ul class="rows hist">
        {#each $s.history as e (e.id)}<li>
            <button
              type="button"
              class="hist-open"
              data-act="speak-entry"
              data-id={e.id}
              onclick={() => app.speak.openEntry(e.id)}
            >
              <Icon name={e.result.ok ? "check" : "cross"} />
              <span class="hist-text">
                <small>{e.topicDe} · {e.word} · {atText(e.at)}</small>
                {#if e.q}<span class="muted" lang="de">{e.q.de}</span>{/if}
                <span lang="de">{e.mine}</span>
                {#if !e.result.ok}<span class="fixed" lang="de">{e.result.fixed}</span>{/if}
              </span>
            </button>
            <button
              type="button"
              class="hist-del"
              data-act="speak-delete"
              data-id={e.id}
              aria-label={t("speak.delete")}
              onclick={() => app.speak.deleteEntry(e.id)}
            >
              <Icon name="close" />
            </button>
          </li>{/each}
      </ul>{:else}<p class="empty">{t("speak.empty")}</p>{/if}
    {#if $s.count || $s.days.length}<button
        type="button"
        class="btn danger-outline"
        data-act="speak-ask-clear"
        onclick={() => app.speak.askClear()}
      >
        {t("speak.clear")}
      </button>{/if}
    {#if $s.confirm}<Confirm
        text={t("speak.clear.q")}
        layout="stack"
        answers={[
          {
            label: t("speak.clear.history"),
            look: "danger-outline",
            act: "speak-clear",
            onpick: () => app.speak.clear(false),
          },
          { label: t("speak.clear.all"), look: "danger", act: "speak-clear-all", onpick: () => app.speak.clear(true) },
          { label: t("cancel"), act: "confirm-cancel", onpick: () => app.speak.cancelClear() },
        ]}
      />{/if}
  </div>
{:else}
  <ScreenHeader title={t("drills.speak")} back={{ act: "go", tab: "drills", go: () => goTab(app, "drills") }} />
  <div class="stack">
    {#if $s.locked}<KeysUnlock
        method={$s.locked}
        busy={$s.busy}
        msg={$s.msg}
        onunlock={(p) => void app.speak.unlock(p)}
      />{:else if !$s.hasKey}<p class="note" data-hook="speak-no-key">
        {t("speak.noKey")}
        <button type="button" class="linkish" data-act="go" data-tab="settings" onclick={() => goTab(app, "settings")}>
          {t("speak.toSettings")}
        </button>
      </p>{:else if $s.unprotected}<p class="note" data-hook="speak-plain">
        {t("keys.plain")}
        <button type="button" class="linkish" data-act="go" data-tab="settings" onclick={() => goTab(app, "settings")}>
          {t("speak.toSettings")}
        </button>
      </p>{/if}
    <button type="button" class="btn primary wide" data-act="speak-random" onclick={() => app.speak.random()}>
      <Icon name="shuffle" />{t("speak.random")}
    </button>
    {#each $s.topics as topic (topic.id)}<section class="group">
        <h2 lang="de">{topic.de}</h2>
        <p class="note">{topic.ru}</p>
        <div class="chips">
          {#each topic.words as w (w.w)}<button
              type="button"
              class="chip"
              lang="de"
              data-act="speak-open"
              data-topic={topic.id}
              data-w={w.w}
              onclick={() => app.speak.open(topic.id, w.w)}
            >
              {w.w}
            </button>{/each}
        </div>
      </section>{/each}
    {#if $s.days.length}<section class="group">
        <h2>{t("speak.days")}</h2>
        <table class="days">
          <thead>
            <tr><th>{t("speak.day")}</th><th>{t("speak.n")}</th><th>✓</th><th>✗</th><th>%</th></tr>
          </thead>
          <tbody>
            {#each $s.days as d (d.day)}<tr>
                <td>{fmtDay(d.day, { day: "numeric", month: "short" })}</td><td>{d.n}</td><td>{d.ok}</td><td>
                  {d.wrong}
                </td><td>{pct(d.ok, d.n)}</td>
              </tr>{/each}
          </tbody>
        </table>
      </section>{/if}
    <button type="button" class="btn wide" data-act="speak-history" onclick={() => app.speak.openHistory()}>
      {t("speak.history", { n: $s.count })}<Icon name="right" />
    </button>
  </div>
{/if}

<style>
  .turn {
    color: var(--accent);
    font: 800 var(--text-s) / 1.3 var(--round);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .word {
    font: 800 24px/1.25 var(--round);
  }
  .q {
    font-size: var(--text-l);
    font-weight: 600;
    line-height: 1.45;
  }
  .speak-in {
    display: block;
    width: 100%;
    resize: vertical;
    padding: 14px 18px;
    border-radius: 20px;
    font-size: 19px;
    line-height: 1.35;
  }
  .linkish {
    padding: 0;
    border: 0;
    background: none;
    color: var(--accent);
    font: inherit;
    font-weight: 700;
    text-decoration: underline;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: var(--gap-s);
    margin-top: 6px;
  }
  .chips .chip {
    border: 0;
    min-height: 36px;
    cursor: pointer;
  }
  .days {
    width: 100%;
    border-collapse: collapse;
    font-variant-numeric: tabular-nums;
  }
  .days th,
  .days td {
    padding: 6px 4px;
    text-align: right;
    border-bottom: 1px dashed var(--dash);
  }
  .days th:first-child,
  .days td:first-child {
    text-align: left;
  }
  .days th {
    color: var(--muted);
    font-size: var(--text-s);
  }
  .hist {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .hist li {
    display: flex;
    align-items: center;
    gap: var(--gap-s);
    padding: 8px 0;
    border-bottom: 1px dashed var(--dash);
  }
  .hist-open {
    flex: 1;
    display: flex;
    align-items: flex-start;
    gap: var(--gap-m);
    min-width: 0;
    padding: 4px 0;
    border: 0;
    background: none;
    color: var(--ink);
    font: inherit;
    text-align: left;
  }
  .hist-open :global(svg) {
    flex: none;
    width: 20px;
    height: 20px;
  }
  .hist-text {
    display: flex;
    flex-direction: column;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .hist-text small,
  .hist-text .muted {
    color: var(--muted);
  }
  .hist-text .fixed {
    color: var(--ok);
    font-weight: 600;
  }
  .hist-del {
    flex: none;
    display: inline-flex;
    padding: 10px;
    border: 0;
    border-radius: 50%;
    background: none;
    color: var(--muted);
  }
  .hist-del :global(svg) {
    width: 18px;
    height: 18px;
  }
  .btn :global(svg) {
    width: 20px;
    height: 20px;
  }
</style>
