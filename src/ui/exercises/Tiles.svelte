<script lang="ts">
  // Levels 3 and 4 (app.js's viewExercise, "3" and "4", and charBoxes): the word's slots, the article where it is
  // asked, and the letter tiles (level 4 with wrong ones); a tile goes into the first empty slot, a filled slot
  // tapped gives its tile back. The tiles placed are the run's, changed in place (Decision 4): every read goes
  // through the view.
  import type { Tiles } from "../../app/exercise.ts";
  import type { RunView } from "../../app/run.ts";
  import * as X from "../../domain/exercises.ts";
  import { dropFocus } from "../actions/focus.ts";
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";
  import { boxesClass, charGroups, glossClass } from "../layout.ts";
  import ArticlePicker from "../parts/ArticlePicker.svelte";

  interface Props {
    view: RunView;
  }

  let { view }: Props = $props();
  const { app } = useUi();
  // the letter of the tile in slot `i`, or ""
  const placed = (tl: Tiles, i: number): string => {
    const id = tl.used[i];
    return id == null ? "" : tl.tiles[id]!.ch;
  };
  // slot `i`'s state: filled, and once answered right or wrong
  const slotClass = (tl: Tiles, i: number, answered: boolean): string =>
    (tl.used[i] === null ? "" : " filled") + (answered ? (X.same(placed(tl, i), tl.chars[i]!) ? " ok" : " bad") : "");
  // the number of slot `i` among the word's slots (an empty slot's name)
  const slotNumber = (tl: Tiles, i: number): number => tl.slots.slice(0, i).filter((s) => s === null).length + 1;
  // A tile or a filled slot tapped: app.js draws the screen anew, which leaves the focus on nothing (the button
  // turns off too). A tile with every slot full does nothing there (no new view) and keeps it.
  function place(id: number): void {
    const before = view;
    app.run.tile(id);
    if (view !== before) dropFocus();
  }
  function slot(i: number): void {
    app.run.slot(i);
    dropFocus();
  }
</script>

{#if view.ex?.screen === "3" || view.ex?.screen === "4"}<p class="ex-title">{t("ex.letters")}</p>
  <p class="gloss{glossClass(view.ex.word.ru)}">{view.ex.word.ru}</p>
  <ArticlePicker {view} />
  <div class="boxes{boxesClass(view.ex.tiles.chars)}" lang="de">
    {#each charGroups(view.ex.tiles.chars) as g, gi (gi)}<span class="bgroup">
        {#each g as i (i)}{#if view.ex.tiles.slots[i] !== null}<span class="cell fixed">
              {view.ex.tiles.chars[i] === " " ? "" : view.ex.tiles.chars[i]}
            </span>{:else}<button
              type="button"
              class="cell slot{slotClass(view.ex.tiles, i, !!view.fb)}"
              data-act="slot"
              data-i={i}
              disabled={view.ex.tiles.used[i] === null || !!view.fb}
              aria-label={placed(view.ex.tiles, i)
                ? undefined
                : t("ex.forms.gapInput", { n: slotNumber(view.ex.tiles, i) })}
              onclick={() => slot(i)}
            >
              {placed(view.ex.tiles, i)}
            </button>{/if}{/each}
      </span>{/each}
  </div>
  <div class="keys tiles">
    {#each view.ex.tiles.tiles as tile (tile.id)}<button
        type="button"
        class="key tile{view.ex.tiles.used.includes(tile.id) ? ' used' : ''}"
        data-act="tile"
        data-id={tile.id}
        disabled={view.ex.tiles.used.includes(tile.id) || !!view.fb}
        lang="de"
        onclick={() => place(tile.id)}
      >
        {tile.ch}
      </button>{/each}
  </div>{/if}

<style>
  .cell.fixed {
    width: auto;
    min-width: calc(var(--cell) * 0.4);
  }
  .cell.slot.filled {
    border-style: solid;
    border-color: var(--line);
    box-shadow: var(--shadow);
  }
  .keys.tiles {
    grid-template-columns: repeat(auto-fill, minmax(46px, 1fr));
    margin-top: 4px;
  }
  .key.used {
    visibility: hidden;
  }
</style>
