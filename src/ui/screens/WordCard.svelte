<script lang="ts">
  // The word's card in Words (app.js's viewWordCard, DESIGN 7): back to the list, the word with its gloss and table
  // of forms, its status, set, group and frequency, "I know this" and "Learn again", every example with its speak
  // button and light bulb (a sentence card has none, DESIGN 15.2), and with ?debug the level buttons and a noun's
  // article exercise to try. A past card's infinitive opens its present card's page, a present card's line
  // "Прошедшее: kam · ist gekommen" its past card's (DESIGN 16.4).
  import type { At } from "../../app/peek.ts";
  import type { WordCard as CardView } from "../../app/words.ts";
  import * as X from "../../domain/exercises.ts";
  import { dropFocus } from "../actions/focus.ts";
  import { closeWord, toTop } from "../actions/nav.ts";
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";
  import Dots from "../parts/Dots.svelte";
  import Example from "../parts/Example.svelte";
  import FormsTable, { tableOf } from "../parts/FormsTable.svelte";
  import FreqBar from "../parts/FreqBar.svelte";
  import PresentOf from "../parts/PresentOf.svelte";
  import Icon from "../parts/Icon.svelte";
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
  // "I know this", "Learn again" and a level button: app.js draws the screen anew, which leaves the focus on
  // nothing, so Enter does not mark the word again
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

<div class="subhead">
  <button type="button" class="back" data-act="close-word" onclick={() => closeWord(app)}>
    <Icon name="left" /><span>{t("back")}</span>
  </button>
</div>
<section class="card wcard">
  <WordHead word={card.word} big reg voice={$shell.voice} />
  <p class="gloss">{card.word.ru}</p>
  <PresentOf word={card.word} open={openLinked} />
  {#if tableOf(card.word)}<FormsTable word={card.word} only={tableOf(card.word)?.only} />{/if}
  {#if card.past}<button
      type="button"
      class="linked"
      data-act="open-linked"
      data-id={card.past.id}
      onclick={() => card.past && openLinked(card.past.id)}
    >
      {t("card.past")}:
      <b lang="de">
        {#each headParts(card.past.head) as p, k (k)}{k ? " " : ""}<span class="wpart">{p}</span>{/each}
      </b>
    </button>{/if}
  <dl class="facts">
    <dt>{t("card.status")}</dt>
    <dd><Dots dots={card.dots} /> {statusText(card.status)}</dd>
    <dt>{t("card.set")}</dt>
    <dd>{titleOf(card.set.title, card.set.id)} · {posText(card.word.pos)}</dd>
    {#if card.group}<dt>{t("card.group")}</dt>
      <dd>{titleOf(card.group.title, card.group.id)} · {t("sets.order", { n: card.group.order })}</dd>{/if}
    {#if card.word.f != null}<dt>{t("card.freq")}</dt>
      <dd><FreqBar f={card.word.f} wide /></dd>{/if}
  </dl>
</section>
<div class="stack">
  <button
    type="button"
    class="btn"
    data-act="know"
    data-id={card.word.id}
    onclick={() => act(() => app.words.markKnown(card.word.id))}
  >
    {t("ex.know")}
  </button>
  <p class="note">{t(X.isSentence(card.word) ? "card.know.noteSentence" : "card.know.note")}</p>
  {#if card.relearn}<button
      type="button"
      class="btn danger-outline"
      data-act="relearn"
      data-id={card.word.id}
      onclick={() => act(() => app.words.relearn(card.word.id))}
    >
      {t("card.reset")}
    </button>{/if}
</div>
{#if !X.isSentence(card.word)}<h2 class="section-h">
    {t("card.examples")} <span class="muted">{card.examples.length || ""}</span>
  </h2>
  {#if card.examples.length}<ul class="examples">
      {#each card.examples as sentence (sentence.idx)}<li>
          <Example wordId={card.word.id} {sentence} cls="" hints={card.hints} {knows} row={{ voice: $shell.voice }} />
        </li>{/each}
    </ul>{:else}<p class="empty">{t("card.noExamples")}</p>{/if}{/if}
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
  .facts {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 6px 12px;
    margin: 4px 0 0;
    font-size: 14.5px;
  }
  .facts dt {
    color: var(--muted);
  }
  .facts dd {
    margin: 0;
  }
  .examples {
    list-style: none;
    margin: 0;
    padding: 0;
    background: var(--surface);
    border-radius: var(--radius-l);
    border: 0.5px solid var(--line);
  }
  .examples li {
    padding: 10px 12px 10px 16px;
    overflow-wrap: anywhere;
  }
  .examples :global(.sent-row) {
    align-items: center;
  }
  .examples li + li {
    border-top: 0.5px solid var(--line);
  }
  .examples :global(b) {
    color: var(--accent);
  }
</style>
