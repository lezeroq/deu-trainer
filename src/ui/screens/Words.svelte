<script lang="ts">
  // The word list: the search field, the filters, the words found with their dots and frequency, "more"; or the card of
  // the word opened. The search reaches the list 150 ms after the last key (Decision 12): a click anywhere, a change of
  // the address bar, a swipe's action and leaving the screen send a search still waiting first, so every other command
  // acts on the list of what was typed. A row swipes (Decision 11): its buttons are drawn here for the rows the action
  // names.
  import type { Action } from "svelte/action";
  import { onDestroy, onMount } from "svelte";
  import { SvelteMap } from "svelte/reactivity";
  import type { Filter } from "../../app/words.ts";
  import * as X from "../../domain/exercises.ts";
  import * as F from "../../domain/forms.ts";
  import { SEARCH_MS, debounce } from "../actions/debounce.ts";
  import { dropFocus } from "../actions/focus.ts";
  import { openWord } from "../actions/nav.ts";
  import { swipeRows } from "../actions/swipeRows.ts";
  import type { SwipeParams } from "../actions/swipeRows.ts";
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";
  import Dots from "../parts/Dots.svelte";
  import FreqBar from "../parts/FreqBar.svelte";
  import Icon from "../parts/Icon.svelte";
  import ScreenHeader from "../parts/ScreenHeader.svelte";
  import { headParts } from "../text.ts";
  import WordCard from "./WordCard.svelte";

  const { app } = useUi();
  const s = app.words.state;
  const FILTERS: readonly Filter[] = ["all", "new", "learning", "learned"];

  // The search typed reaches the list when its time is up: the rows are then drawn anew, closed
  // (`typed` counts these for the swipe). Sent early, before a command or a route, it is the command's draw.
  let typed = $state(0);
  let early = false;
  const search = debounce<string>(SEARCH_MS, (term) => {
    app.words.search(term);
    if (!early) typed++;
  });
  const sendSearch = (): void => {
    early = true;
    search.flush();
    early = false;
  };
  // the field shows the search when it is drawn (the list after a card, the screen again); typing is its own
  const seed: Action<HTMLInputElement, string> = (node, term) => {
    node.value = term;
  };
  // A click is about to act (here, on the toast's undo, on a tab), or the address bar to route (the back gesture:
  // popstate comes before the hashchange that App routes on): the search still waiting goes first, while the list
  // is on the screen.
  onMount(() => {
    const flush = (): void => sendSearch();
    document.addEventListener("click", flush, true);
    addEventListener("popstate", flush);
    return () => {
      document.removeEventListener("click", flush, true);
      removeEventListener("popstate", flush);
    };
  });
  onDestroy(() => sendSearch());

  // the rows whose swipe buttons are drawn, with "Learn again" or not
  const buttons = new SvelteMap<string, boolean>();
  const swipe: Omit<SwipeParams, "typed"> = {
    canReset: (id) => !!$s.rows.find((r) => r.word.id === id)?.reset,
    buttons(id, reset) {
      if (reset === null) buttons.delete(id);
      else buttons.set(id, reset);
    },
    act(id, side) {
      sendSearch();
      app.words.swipe(id, side);
    },
  };
</script>

{#if $s.card}<WordCard card={$s.card} />{:else}<ScreenHeader title={t("tab.words")} />
  <div class="list-controls">
    <input
      id="word-search"
      class="search"
      type="search"
      placeholder={t("words.search")}
      aria-label={t("words.search")}
      autocapitalize="off"
      autocomplete="off"
      autocorrect="off"
      spellcheck="false"
      use:seed={$s.term}
      oninput={(e) => search.call(e.currentTarget.value)}
    />
    <div class="seg" role="group">
      {#each FILTERS as k (k)}<button
          type="button"
          class="seg-btn"
          data-act="word-filter"
          data-f={k}
          aria-pressed={$s.filter === k}
          onclick={() => {
            app.words.filter(k);
            dropFocus(); // the screen is drawn anew
          }}
        >
          {t(`words.${k}`)}
        </button>{/each}
    </div>
  </div>
  <div id="word-list">
    {#if $s.hits}<p class="note">{t("words.count", { n: $s.hits, total: $s.total })}</p>
      <div class="wlist">
        <ul class="wrows" use:swipeRows={{ ...swipe, typed }}>
          {#each $s.rows as row (row.word.id)}<li>
              {#if buttons.has(row.word.id)}<button
                  type="button"
                  class="wact know"
                  data-act="swipe-know"
                  data-id={row.word.id}
                  tabindex="-1"
                >
                  <span class="wact-in"><Icon name="check" /><span>{t("ex.know")}</span></span>
                </button>{#if buttons.get(row.word.id)}<button
                    type="button"
                    class="wact reset"
                    data-act="swipe-reset"
                    data-id={row.word.id}
                    tabindex="-1"
                  >
                    <span class="wact-in"><Icon name="again" /><span>{t("card.reset")}</span></span>
                  </button>{/if}{/if}<button
                type="button"
                class="wrow"
                data-act="open-word"
                data-id={row.word.id}
                onclick={() => openWord(app, row.word.id)}
              >
                <span class="wmain">
                  <span class="wde-s" lang="de">
                    {#if F.isPast(row.word)}{#each headParts(F.pastHead(row.word)) as p, k (k)}{k ? " " : ""}<span
                          class="wpart"
                        >
                          {p}
                        </span>{/each}{:else}{X.withArticle(row.word)}{/if}
                  </span><span class="wru{X.isSentence(row.word) ? ' whole' : ''}">
                    {row.word.ru}
                  </span>
                </span>
                <span class="wside"><Dots dots={row.dots} /><FreqBar f={row.word.f} /></span>
              </button>
            </li>{/each}
        </ul>
        {#if $s.more}<button
            type="button"
            class="wmore"
            data-act="words-more"
            onclick={() => {
              app.words.more();
              dropFocus(); // the list is drawn anew
            }}
          >
            {t("words.more")}
          </button>{/if}
      </div>{:else}<p class="empty">{t("words.empty")}</p>{/if}
  </div>{/if}

<style>
  .list-controls {
    display: flex;
    flex-direction: column;
    gap: var(--gap-l);
  }
  /* the filters: a pill track on the page, the picked one sage */
  .list-controls .seg {
    background: var(--surface);
  }
  #word-list > .note {
    padding: 0 4px;
  }
  /* the list: a card of rows split by dashed rules, which move with a swiped row; "more" is its last row */
  .wlist {
    margin: 8px 0 0;
    background: var(--surface);
    border-radius: var(--radius-card);
    overflow: hidden;
  }
  .wrows {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .wmore {
    position: relative;
    width: 100%;
    min-height: 56px;
    padding: 10px 18px;
    border: 0;
    background: var(--surface);
    color: var(--ink);
    font: 800 var(--text-body) / 1.25 var(--round);
  }
  .wmore::before {
    content: "";
    position: absolute;
    top: 0;
    left: 18px;
    right: 18px;
    border-top: 2px dashed var(--dash);
  }
  .wmore:active {
    background: var(--surface-2);
  }
  .wrows li {
    position: relative;
    overflow: hidden;
  }
  .wrows li + li .wrow::before {
    content: "";
    position: absolute;
    top: 0;
    left: 18px;
    right: 18px;
    border-top: 2px dashed var(--dash);
  }
  .wrow {
    position: relative;
    z-index: 1;
    width: 100%;
    display: flex;
    align-items: center;
    gap: var(--gap-l);
    min-height: 62px;
    padding: 10px 18px;
    border: 0;
    background: var(--surface);
    text-align: left;
    touch-action: pan-y; /* sideways: a swipe of the row (swipeRows.ts); up and down: the list scrolls */
    content-visibility: auto;
    contain-intrinsic-size: auto 62px;
  }
  /* the buttons a swipe uncovers: "Уже знаю" at the right edge, "Учить заново" at the left (DESIGN 7) */
  .wact {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 0;
    display: flex;
    align-items: center;
    overflow: hidden;
    padding: 0;
    border: 0;
    border-radius: 0;
    color: var(--accent-ink);
    font-size: 13px;
    font-weight: 700;
  }
  .wact.know {
    right: 0;
    justify-content: flex-end;
    background: var(--accent);
  }
  .wact.reset {
    left: 0;
    justify-content: flex-start;
    background: var(--bad);
  }
  /* stage two: the label follows the row's edge */
  .wact.know:global(.full) {
    justify-content: flex-start;
  }
  .wact.reset:global(.full) {
    justify-content: flex-end;
  }
  .wact-in {
    flex: none;
    width: 96px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    padding: 0 6px;
    line-height: 1.15;
    text-align: center;
    opacity: var(--fade, 1);
  }
  .wact :global(svg) {
    width: 22px;
    height: 22px;
  }
  .wrows li:global(.snap) .wrow {
    transition: transform 0.2s ease;
  }
  .wrows li:global(.snap) .wact {
    transition: width 0.2s ease;
  }
  .wmain {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .wde-s {
    font: 800 17px/1.3 var(--round);
    overflow-wrap: anywhere;
  }
  .wru {
    font-size: var(--text-s);
    font-weight: 600;
    color: var(--muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* a sentence card's translation wraps as its sentence does (DESIGN 15.2: never cut) */
  .wru.whole {
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .wside {
    flex: none;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: var(--gap-s);
  }
</style>
