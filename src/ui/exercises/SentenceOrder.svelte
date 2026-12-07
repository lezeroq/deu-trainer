<script lang="ts">
  // A sentence card's level 2 (DESIGN 15.2, `so`): the Russian, a slot for each German word with the final
  // punctuation after them, and the words as tiles. A tile goes into the first empty slot, a filled slot tapped gives
  // its tile back; the last slot keeps the punctuation at its side. Once answered each slot is green where its word
  // stands right, red where not. The order is the run's, changed in place: every read goes through the view.
  import { tick } from "svelte";
  import type { Order } from "../../app/exercise.ts";
  import type { RunView } from "../../app/run.ts";
  import * as X from "../../domain/exercises.ts";
  import { dropFocus } from "../actions/focus.ts";
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";
  import { glossClass } from "../layout.ts";

  interface Props {
    view: RunView;
  }

  let { view }: Props = $props();
  const { app } = useUi();
  // the word in slot `i`, or ""
  const placed = (o: Order, i: number): string => {
    const k = o.used[i];
    return k == null ? "" : o.tiles[k]!;
  };
  // slot `i`'s state: filled, and once answered right or wrong (equal words may stand in either place)
  const slotClass = (v: RunView, o: Order, i: number): string => {
    if (o.used[i] === null) return "";
    if (!v.fb || !v.ex) return " filled";
    return X.same(placed(o, i), X.sentenceWords(v.ex.word.w)[i]) ? " filled ok" : " filled bad";
  };
  // A tile placed: the focus goes on to the next tile not placed yet, or to "Проверить" once every tile is placed,
  // so the keyboard goes on from there (Enter checks). A filled slot tapped: the screen is drawn anew, which leaves
  // the focus on nothing.
  async function tile(i: number): Promise<void> {
    const before = view;
    app.run.orderTile(i);
    if (view === before || view.ex?.screen !== "so") return;
    const used = view.ex.order.used;
    const n = view.ex.order.tiles.length;
    const next = [...Array(n).keys()].map((k) => (i + 1 + k) % n).find((k) => !used.includes(k));
    await tick(); // the button is drawn on (the tile placed hides, "Проверить" turns on)
    const el = document.querySelector<HTMLButtonElement>(
      next === undefined ? '[data-act="check-order"]' : `[data-act="order-tile"][data-i="${next}"]`,
    );
    if (el) el.focus();
    else dropFocus();
  }
  function slot(i: number): void {
    app.run.orderSlot(i);
    dropFocus();
  }
</script>

{#snippet slotButton(k: number | null, i: number)}{#if view.ex?.screen === "so"}<button
      type="button"
      class="word slot{slotClass(view, view.ex.order, i)}"
      data-act="order-slot"
      data-i={i}
      disabled={k === null || !!view.fb}
      aria-label={k === null ? t("ex.sentence.slot", { n: i + 1 }) : undefined}
      onclick={() => slot(i)}
    >
      {placed(view.ex.order, i)}
    </button>{/if}{/snippet}
{#if view.ex?.screen === "so"}<p class="ex-title">{t("ex.sentence.order")}</p>
  <p class="gloss{glossClass(view.ex.word.ru)}">{view.ex.word.ru}</p>
  <div class="line" lang="de">
    {#each view.ex.order.used as k, i (i)}{#if i < view.ex.order.used.length - 1}{@render slotButton(k, i)}{:else}<span
          class="last"
        >
          {@render slotButton(k, i)}{#if view.ex.order.end}<span class="end">{view.ex.order.end}</span>{/if}
        </span>{/if}{/each}
  </div>
  <div class="tiles" lang="de">
    {#each view.ex.order.tiles as w, i (i)}<button
        type="button"
        class="word tile{view.ex.order.used.includes(i) ? ' used' : ''}"
        data-act="order-tile"
        data-i={i}
        disabled={view.ex.order.used.includes(i) || !!view.fb}
        onclick={() => tile(i)}
      >
        {w}
      </button>{/each}
  </div>{/if}

<style>
  .line,
  .tiles {
    display: flex;
    flex-wrap: wrap;
    gap: var(--gap-m);
    align-items: flex-end;
  }
  .line {
    min-height: 52px;
    padding-bottom: 4px;
  }
  /* the last slot and the final punctuation wrap together */
  .last {
    display: flex;
    align-items: flex-end;
    gap: 2px;
    max-width: 100%;
  }
  .tiles {
    margin-top: 6px;
    justify-content: center;
  }
  .word {
    min-width: 52px;
    max-width: 100%;
    min-height: 46px;
    padding: 6px 12px;
    border-radius: var(--radius-s);
    font: 700 21px/1.2 var(--round);
    color: var(--ink);
    overflow-wrap: anywhere;
  }
  .tile {
    border: 1px solid var(--line);
    background: var(--surface);
    box-shadow: var(--shadow);
  }
  .tile:active:not(:disabled) {
    background: var(--accent-soft);
  }
  .tile.used {
    visibility: hidden;
  }
  .slot {
    border: 1.5px dashed var(--muted);
    background: var(--surface);
  }
  .slot:disabled {
    opacity: 1;
    cursor: default;
  }
  .slot.filled {
    border-style: solid;
    border-color: var(--line);
    box-shadow: var(--shadow);
  }
  .slot.ok {
    border-color: var(--ok);
    background: var(--ok-soft);
    color: var(--ok);
  }
  .slot.bad {
    border-color: var(--bad);
    background: var(--bad-soft);
    color: var(--bad);
  }
  .end {
    font: 700 24px/46px var(--round);
  }
</style>
