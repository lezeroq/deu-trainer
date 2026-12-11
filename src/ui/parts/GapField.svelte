<script lang="ts">
  // A gap typed into, in a verb's sentence (FormsGap) or a sentence card's blanks (SentenceBlanks): `i` its number
  // among the gaps, `last` the last one (Enter checks there, elsewhere it moves on). It grows with what is typed: its
  // first width tells nothing about the answer. `wide`: a verb without a sentence, one field with the answer field's
  // look (`#answer`). The text is the caller's (`value`, `oninput`): no redraw writes it.
  interface Props {
    i: number;
    last: boolean;
    value: string;
    label: string;
    wide?: boolean;
    lang?: string;
    disabled?: boolean;
    oninput: (value: string) => void;
  }

  let { i, last, value, label, wide = false, lang, disabled = false, oninput }: Props = $props();

  const grown = (text: string): string | undefined =>
    text.length > 4 ? `calc(${text.length + 1.5}ch + 8px)` : undefined;
</script>

<input
  class="gap-in{wide ? ' answer' : ''}"
  id={wide ? "answer" : undefined}
  data-i={i}
  type="text"
  {lang}
  {value}
  aria-label={label}
  autocapitalize="off"
  autocomplete="off"
  autocorrect="off"
  spellcheck="false"
  enterkeyhint={last ? "done" : "next"}
  {disabled}
  style:width={wide ? undefined : grown(value)}
  oninput={(e) => oninput(e.currentTarget.value)}
/>

<style>
  .gap-in {
    width: 4.6em;
    max-width: 100%;
    margin: 0 2px;
    padding: 0 4px;
    border: 0;
    border-bottom: 3px solid var(--accent);
    border-radius: 10px 10px 0 0;
    background: var(--accent-soft);
    color: var(--ink);
    font: inherit;
    font-weight: 800;
    line-height: 1.3;
    text-align: center;
    -webkit-appearance: none;
    appearance: none;
  }
  .gap-in:focus {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  /* one field without a sentence: the round answer pill (base.css .answer) */
  .gap-in.answer {
    width: 100%;
    margin: 0;
    border: 2px solid transparent;
    border-radius: 30px;
    background: var(--surface);
    text-align: left;
  }
  .gap-in.answer:focus {
    outline: none;
    border-color: var(--accent);
  }
</style>
