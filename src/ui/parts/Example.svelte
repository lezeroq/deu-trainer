<script lang="ts">
  // An example sentence (app.js's sentenceHTML, tapWord, hintParts and sentenceBlock): the marked word in bold, every
  // word tappable (DESIGN 11.4), and where there is a translation the light bulb that shows it. `gap(mark, i)` draws
  // the i-th mark instead (an exercise before its answer). A tappable word is a span with the role of a button, so
  // lines still break between a word and its punctuation; one that matches no word of the loaded sets looks plain.
  // `forms`: a verb's sentence with its two-stage bulb instead (formsHintBlock, DESIGN 11.2 and 18): the translation,
  // then the infinitive, then the bulb opens and closes the translation; without a translation the first tap shows
  // the infinitive and the bulb is used up. `inf`: the infinitive is shown (`ex.infOpen`); the translation is open
  // as every sentence's, in `hints`. `switch`: level 5's sentence, whose bulb is the switch `tr` too (DESIGN 18).
  // `row`: a sentence of the word's card (viewWordCard): the sentence, its speak button (with a voice) and its bulb in
  // one row, the translation under it.
  import type { Snippet } from "svelte";
  import { hintKey } from "../../app/catalog.ts";
  import type { Sentence } from "../../app/catalog.ts";
  import type { At } from "../../app/peek.ts";
  import * as X from "../../domain/exercises.ts";
  import * as F from "../../domain/forms.ts";
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";
  import { formsBulb } from "../text.ts";
  import Icon from "./Icon.svelte";
  import SpeakButton from "./SpeakButton.svelte";

  interface Props {
    wordId: string;
    sentence: Sentence;
    cls: string;
    hints: ReadonlySet<string>;
    knows: (word: string, at: At) => boolean;
    gap?: Snippet<[mark: string, i: number]>;
    forms?: { inf: boolean; infinitive: string };
    switch?: boolean;
    row?: { voice: boolean };
  }

  let { wordId, sentence, cls, hints, knows, gap, forms, switch: isSwitch = false, row }: Props = $props();
  const { app } = useUi();

  // the sentence's parts with its marks, and its tokens by part (the sentence is a value of the view, never changed)
  const parts = $derived(X.parseSentence(sentence.text));
  const tokens = $derived(F.sentenceTokens(sentence.text));
  const key = $derived(hintKey(wordId, sentence.idx));
  // the verb's bulb: on or not, used up or not, and its name
  const bulb = $derived(formsBulb(!!sentence.ru, hints.has(key), !!forms?.inf));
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
{#snippet hintButton()}<button
    type="button"
    class="hint-btn"
    data-act="hint"
    data-key={key}
    aria-pressed={hints.has(key)}
    aria-label={t("hint.label")}
    onclick={() => (isSwitch ? app.run.gapHint() : app.run.hint(key))}
  >
    <Icon name="bulb" />
  </button>{/snippet}
{#snippet translation(ru: string)}<p class="tr" lang="ru" data-tr={key} hidden={!hints.has(key)}>{ru}</p>{/snippet}
{#if forms}<div class="sent">
    <div class="sent-row">
      <p class={cls} lang="de">{@render text()}</p>
      <button
        type="button"
        class="hint-btn{bulb.used ? ' used' : ''}"
        data-act="hint-forms"
        aria-pressed={bulb.pressed}
        aria-label={bulb.label}
        disabled={bulb.used}
        onclick={() => app.run.formsHint()}
      >
        <Icon name="bulb" />
      </button>
    </div>
    {#if sentence.ru}<p class="tr" lang="ru" data-hint="tr" hidden={!hints.has(key)}>{sentence.ru}</p>{/if}
    <p class="hint-inf" lang="de" data-hint="inf" hidden={!forms.inf}>{forms.infinitive}</p>
  </div>{:else if row}<div class="sent-row">
    <span lang="de">{@render text()}</span>{#if row.voice}<SpeakButton
        text={X.plainSentence(sentence.text)}
        cls="small"
      />{/if}{#if sentence.ru}{@render hintButton()}{/if}
  </div>
  {#if sentence.ru}{@render translation(sentence.ru)}{/if}{:else if sentence.ru}<div class="sent">
    <div class="sent-row">
      <p class={cls} lang="de">{@render text()}</p>
      {@render hintButton()}
    </div>
    {@render translation(sentence.ru)}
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
  /* the second stage of a verb sentence's bulb: the infinitive, German, set apart from the translation */
  .hint-inf {
    margin: 4px 0 0;
    font: 700 19px/1.3 var(--round);
    color: var(--accent);
    overflow-wrap: anywhere;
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
  /* step 7: the gaps are fields inside the sentence */
  .fsent {
    line-height: 1.75;
  }
</style>
