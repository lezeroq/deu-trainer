<script lang="ts">
  // An example sentence (app.js's sentenceHTML, tapWord, hintParts and sentenceBlock): the marked word in bold, every
  // word tappable (DESIGN 11.4), and where there is a translation the light bulb that shows it. `gap(mark, i)` draws
  // the i-th mark instead (an exercise before its answer). A tappable word is a span with the role of a button, so
  // lines still break between a word and its punctuation; one that matches no word of the loaded sets looks plain.
  import type { Snippet } from "svelte";
  import type { Sentence } from "../../app/catalog.ts";
  import type { At } from "../../app/peek.ts";
  import * as X from "../../domain/exercises.ts";
  import * as F from "../../domain/forms.ts";
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";
  import Icon from "./Icon.svelte";

  interface Props {
    wordId: string;
    sentence: Sentence;
    cls: string;
    hints: ReadonlySet<string>;
    knows: (word: string, at: At) => boolean;
    gap?: Snippet<[mark: string, i: number]>;
  }

  let { wordId, sentence, cls, hints, knows, gap }: Props = $props();
  const { app } = useUi();

  // the sentence's parts with its marks, and its tokens by part (the sentence is a value of the view, never changed)
  const parts = $derived(X.parseSentence(sentence.text));
  const tokens = $derived(F.sentenceTokens(sentence.text));
  const key = $derived(`${wordId}:${sentence.idx}`);
  // the number of the mark of part `part`
  const markIndex = (part: number): number => parts.slice(0, part).filter((p) => p.mark !== undefined).length;
  const at = (x: { start: boolean; mark: boolean }): At => ({ start: x.start, mark: x.mark, own: wordId });
  // Enter and Space on a tappable word do its tap
  function onKey(e: KeyboardEvent, word: string, where: At): void {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    app.peek.open(word, where);
  }
</script>

{#snippet words(part: number)}{#each tokens as x, i (i)}{#if x.part === part}{#if "word" in x}<span
          class="tw{knows(x.word, at(x)) ? '' : ' none'}"
          role="button"
          tabindex="0"
          data-act="tap"
          data-t={x.word}
          data-s={x.start ? "1" : undefined}
          data-m={x.mark ? "1" : undefined}
          data-own={wordId}
          onclick={() => app.peek.open(x.word, at(x))}
          onkeydown={(e) => onKey(e, x.word, at(x))}
        >
          {x.word}
        </span>{:else}{x.text}{/if}{/if}{/each}{/snippet}
{#snippet text()}{#each parts as p, part (part)}{#if p.mark !== undefined && gap}{@render gap(
        p.mark,
        markIndex(part),
      )}{:else if p.mark !== undefined}<b>{@render words(part)}</b>{:else}{@render words(part)}{/if}{/each}{/snippet}
{#if sentence.ru}<div class="sent">
    <div class="sent-row">
      <p class={cls} lang="de">{@render text()}</p>
      <button
        type="button"
        class="hint-btn"
        data-act="hint"
        data-key={key}
        aria-pressed={hints.has(key)}
        aria-label={t("hint.label")}
        onclick={() => app.run.hint(key)}
      >
        <Icon name="bulb" />
      </button>
    </div>
    <p class="tr" lang="ru" data-tr={key} hidden={!hints.has(key)}>{sentence.ru}</p>
  </div>{:else}<p class={cls} lang="de">{@render text()}</p>{/if}

<style>
  .example,
  .sentence {
    margin: 0;
    font-size: var(--text-l);
    line-height: 1.45;
    overflow-wrap: anywhere;
  }
  .example b {
    color: var(--accent);
  }
  .sentence {
    font-size: 22px;
    font-weight: 600;
  }
  .tw {
    cursor: pointer;
    border-radius: 4px;
    text-decoration: underline dotted color-mix(in srgb, currentColor 40%, transparent);
    text-decoration-thickness: 1.5px;
    text-underline-offset: 0.22em;
  }
  .tw.none {
    text-decoration: none;
  }
  .tw:active {
    background: var(--accent-soft);
  }
</style>
