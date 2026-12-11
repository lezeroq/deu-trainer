<script lang="ts">
  // The word's card in Words (DESIGN 22.4): the sub-screen header with the way back to the list, the word with its
  // article, marker and plural, its gloss, chips of its part of speech and set and the speak disc; a past card's
  // infinitive; the table of forms; a present card's line "Прошедшее: kam · ist gekommen"; its status, set, group and
  // frequency; "I know this" and "Learn again"; every example with its speak button and light bulb (a sentence card has
  // none, DESIGN 15.2), and with ?debug the level buttons and a noun's article exercise to try. The linked lines open
  // the other card's page (DESIGN 16.4). The table, the facts and the examples are folder cards, their tabs left,
  // right, left.
  import type { At } from "../../app/peek.ts";
  import type { WordCard as CardView } from "../../app/words.ts";
  import * as X from "../../domain/exercises.ts";
  import * as F from "../../domain/forms.ts";
  import { dropFocus } from "../actions/focus.ts";
  import { closeWord, toTop } from "../actions/nav.ts";
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";
  import Dots from "../parts/Dots.svelte";
  import Example from "../parts/Example.svelte";
  import FormsTable, { tableOf } from "../parts/FormsTable.svelte";
  import FreqBar from "../parts/FreqBar.svelte";
  import Icon from "../parts/Icon.svelte";
  import PresentOf from "../parts/PresentOf.svelte";
  import ScreenHeader from "../parts/ScreenHeader.svelte";
  import WordHead from "../parts/WordHead.svelte";
  import { headParts, posText, statusText, titleOf } from "../text.ts";

  interface Props {
    card: CardView;
  }

  let { card }: Props = $props();
  const { app } = useUi();
  const shell = app.shell.state;
  // a word of a sentence looks tappable when it is a word of the loaded sets; it reads the card, so the sentences
  // ask again at every view (a set loaded, switched)
  const knows = (word: string, at: At): boolean => {
    void card;
    return app.peek.knows(word, at);
  };
  // "I know this", "Learn again" and a level button: the screen is drawn anew, which lets go of the focus, so Enter
  // does not mark the word again
  function act(cmd: () => void): void {
    cmd();
    dropFocus();
  }
  // a linked word's page shows from its top; the focus goes with the page drawn anew
  function openLinked(id: string): void {
    app.words.openLinked(id);
    dropFocus();
    toTop();
  }
</script>

<div class="wcard wpage" class:sentence-card={X.isSentence(card.word)}>
  <ScreenHeader
    sub
    back={{ act: "close-word", go: () => closeWord(app) }}
    speak={$shell.voice ? F.headOf(card.word, ", ") : null}
  >
    {#snippet head()}<WordHead word={card.word} big reg heading voice={false} />
      <p class="gloss">{card.word.ru}</p>{/snippet}
    {#snippet chips()}<span class="chip">{posText(card.word.pos)}</span><span class="chip">
        {titleOf(card.set.title, card.set.id)}
      </span>{/snippet}
  </ScreenHeader>
  <PresentOf word={card.word} open={openLinked} />
  {#if tableOf(card.word)}<FormsTable word={card.word} only={tableOf(card.word)?.only} />{/if}
  {#if card.past}<button
      type="button"
      class="linked"
      data-act="open-linked"
      data-id={card.past.id}
      onclick={() => card.past && openLinked(card.past.id)}
    >
      <span class="lk-text">
        {t("card.past")}
        <b lang="de">
          {#each headParts(card.past.head) as p, k (k)}{k ? " " : ""}<span class="wpart">{p}</span>{/each}
        </b>
      </span>
      <span class="lk-go"><Icon name="right" /></span>
    </button>{/if}
  <section class="card folder right facts-card">
    <h2>{t("card.facts")}</h2>
    <dl class="facts">
      <div>
        <dt>{t("card.status")}</dt>
        <dd class="status"><Dots dots={card.dots} big /> <span>{statusText(card.status)}</span></dd>
      </div>
      <div>
        <dt>{t("card.set")}</dt>
        <dd>{titleOf(card.set.title, card.set.id)} · {posText(card.word.pos)}</dd>
      </div>
      {#if card.group}<div>
          <dt>{t("card.group")}</dt>
          <dd>{titleOf(card.group.title, card.group.id)} · {t("sets.order", { n: card.group.order })}</dd>
        </div>{/if}
      {#if card.word.f != null}<div>
          <dt>{t("card.freq")}</dt>
          <dd><FreqBar f={card.word.f} wide /></dd>
        </div>{/if}
    </dl>
  </section>
</div>
<div class="stack marks">
  <button
    type="button"
    class="btn know"
    data-act="know"
    data-id={card.word.id}
    onclick={() => act(() => app.words.markKnown(card.word.id))}
  >
    <Icon name="check" />{t("ex.know")}
  </button>
  <p class="note center">{t(X.isSentence(card.word) ? "card.know.noteSentence" : "card.know.note")}</p>
  {#if card.relearn}<button
      type="button"
      class="btn danger-outline relearn"
      data-act="relearn"
      data-id={card.word.id}
      onclick={() => act(() => app.words.relearn(card.word.id))}
    >
      <Icon name="again" />{t("card.reset")}
    </button>{/if}
</div>
{#if !X.isSentence(card.word)}<section class="card folder ex-card">
    <h2 class="section-h">
      {t("card.examples")} <span class="muted">{card.examples.length || ""}</span>
    </h2>
    {#if card.examples.length}<ul class="examples">
        {#each card.examples as sentence (sentence.idx)}<li>
            <Example wordId={card.word.id} {sentence} cls="" hints={card.hints} {knows} row={{ voice: $shell.voice }} />
          </li>{/each}
      </ul>{:else}<p class="empty">{t("card.noExamples")}</p>{/if}
  </section>{/if}
{#if card.debug}<section class="group debug">
    <h2>{t("debug.level")}</h2>
    <div class="row-btns">
      {#each card.debug.steps as step (step.s)}<button
          type="button"
          class="btn small"
          data-act="debug-level"
          data-id={card.word.id}
          data-s={step.s}
          onclick={() => act(() => app.debug?.level(card.word.id, step.s))}
        >
          {step.label}
        </button>{/each}
    </div>
  </section>
  {#if card.debug.tryArt}<section class="group debug">
      <h2>{t("debug.try")}</h2>
      <div class="row-btns">
        <button
          type="button"
          class="btn small"
          data-act="debug-try"
          data-id={card.word.id}
          data-ex={X.ART}
          onclick={() => app.debug?.tryArt(card.word.id)}
        >
          {t("level.art")}
        </button>
      </div>
    </section>{/if}{/if}

<style>
  /* the page's parts as the view spaces them; the header's wave overlaps the first one */
  .wpage {
    gap: var(--gap-2xl);
  }
  /* the head on the band: the word big (smaller as it grows longer: base.css's len classes), header ink, never
     muted; the marker and the plural quieter by size, not by colour */
  .wpage :global(.whead) {
    gap: 0;
  }
  .wpage :global(.wde) {
    margin: 0;
    color: var(--header-ink);
    font: 800 min(44px, 11.2vw) / 1.1 var(--round);
    letter-spacing: -1px;
    overflow-wrap: break-word;
  }
  .wpage :global(.wde.len-l) {
    font-size: min(34px, 8.6vw);
    letter-spacing: -0.5px;
  }
  .wpage :global(.wde.len-xl) {
    font-size: min(28px, 7.4vw);
    letter-spacing: -0.3px;
  }
  .sentence-card :global(.wde.len-xl) {
    font-size: 24px;
    line-height: 1.25;
    letter-spacing: 0;
  }
  .wpage :global(.wreg) {
    color: var(--header-ink);
    font-size: 0.45em;
    font-weight: 800;
  }
  .wpage :global(.wpl) {
    color: var(--header-ink);
    font: 700 16px/1.35 var(--round);
  }
  .wpage .gloss {
    margin: 2px 0 0;
    color: var(--header-ink);
    font: 700 20px/1.3 var(--round);
  }
  /* the table of forms: a folder card, its title the tab on the left */
  .wpage :global(.fbox) {
    position: relative;
    margin-top: 34px;
    padding: 4px 18px;
    border-radius: 0 var(--radius-card) var(--radius-card) var(--radius-card);
    background: var(--surface);
  }
  .wpage :global(.fbox .forms-h) {
    position: absolute;
    bottom: 100%;
    left: 0;
    max-width: 100%;
    height: 34px;
    margin: 0;
    padding: 0 18px;
    border-radius: var(--radius-tab) var(--radius-tab) 0 0;
    background: var(--surface);
    color: var(--ink);
    font: 800 15px/34px var(--round);
    letter-spacing: 0;
    text-transform: none;
    white-space: nowrap;
  }
  /* the facts: label left, value right, split by dashed rules */
  .facts {
    margin: 0;
  }
  .facts > div {
    display: grid;
    grid-template-columns: minmax(84px, 30%) minmax(0, 1fr);
    align-items: center;
    gap: var(--gap-m);
    min-height: 44px;
    padding: 6px 0;
    border-top: 2px dashed var(--dash);
  }
  .facts > div:first-child {
    border-top: 0;
  }
  .facts dt {
    color: var(--muted);
    font: 700 var(--text-s) / 1.3 var(--round);
  }
  .facts dd {
    margin: 0;
    font: 700 var(--text-m) / 1.35 var(--round);
    overflow-wrap: anywhere;
  }
  .facts .status {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 10px;
  }
  .facts-card {
    padding: 8px 18px;
  }
  /* "I know this" outlined sage, its note, "Learn again" outlined in the danger colour: full-width pills */
  .marks {
    gap: var(--gap-m);
  }
  .marks .btn {
    width: 100%;
    min-height: 56px;
    font: 800 17px/1.2 var(--round);
  }
  .marks .btn :global(svg) {
    width: 18px;
    height: 18px;
    stroke-width: 3;
  }
  .btn.know {
    border-color: var(--accent);
    background: transparent;
    color: var(--accent);
  }
  .marks .note {
    margin-bottom: 6px;
    font-weight: 600;
  }
  /* the examples: a folder card of rows split by dashed rules, the word in the sentence green */
  .ex-card {
    padding: 4px 8px 4px 18px;
  }
  .examples {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .examples li {
    padding: 12px 0;
    overflow-wrap: anywhere;
  }
  .examples li + li {
    border-top: 2px dashed var(--dash);
  }
  .examples :global(.sent-row) {
    align-items: center;
    gap: 0;
  }
  .examples :global(.sent-row > span) {
    font: 600 16px/1.4 var(--font);
  }
  .examples :global(b) {
    color: var(--ok);
    font-weight: 800;
  }
  .examples :global(.tr) {
    margin-right: 10px;
  }
  /* the bulb in a round of the page's colour; its 48 px tap area as before */
  .examples :global(.hint-btn) {
    margin: -8px 0;
    background: radial-gradient(circle, var(--bg) 0 16px, transparent 16.5px);
  }
  .examples :global(.hint-btn[aria-pressed="true"]) {
    background: radial-gradient(circle, color-mix(in srgb, var(--gold) 22%, var(--bg)) 0 16px, transparent 16.5px);
  }
  .examples :global(.hint-btn svg) {
    width: 18px;
    height: 18px;
  }
  .examples :global(.speak.small) {
    width: 48px;
    height: 48px;
    margin: -8px 0;
    background: radial-gradient(circle, var(--bg) 0 16px, transparent 16.5px);
  }
  .ex-card .empty {
    padding: 20px 12px;
  }
</style>
