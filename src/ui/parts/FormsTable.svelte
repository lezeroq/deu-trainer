<script module lang="ts">
  import * as F from "../../domain/forms.ts";
  import type { Slot, Word } from "../../domain/types.ts";

  // The table on the card, the word page and the word sheet (app.js's tableOf): verbs with an irregular form only;
  // a vowel-change verb shows its tag instead, one that also deviates (nimmst, lädt) its du and er rows. A past card
  // always shows its Präteritum (DESIGN 16.2).
  export function tableOf(w: Word): { only: readonly Slot[] | null } | null {
    if (F.isPast(w)) return { only: null };
    if (!F.isFormsWord(w) || !w.irr.length) return null;
    if (w.vc) return w.vc.rows.length ? { only: w.vc.rows } : null;
    return { only: null };
  }
</script>

<script lang="ts">
  // The forms of a verb by person (app.js's formsTableHTML and partsHTML, DESIGN 11.3): endings quiet, what is
  // irregular in the accent colour, where the regular form has more letters a struck-through mark above the join.
  // `results`: a sitting's answers by slot, in a third column; `need`: the slot a sentence asked for, its row marked;
  // `only`: the rows shown. A past card's table (DESIGN 16.3) is its Präteritum, then a row "Perfekt" with the
  // Perfekt of er, marked instead of a slot's row when `perf` (a Perfekt sentence was asked).
  import { t } from "../i18n.svelte.ts";
  import Icon from "./Icon.svelte";

  interface Props {
    word: Word;
    results?: Partial<Record<Slot, { ok: boolean; given: string | null }>> | null;
    need?: Slot | null;
    perf?: boolean;
    only?: readonly Slot[] | null;
  }

  let { word, results = null, need = null, perf = false, only = null }: Props = $props();
  const past = $derived(F.isPast(word));
  const table = $derived(past ? F.pretTable(word) : F.isFormsWord(word) ? F.formsTable(word) : null);
  const perfekt = $derived(past ? F.pastRight(word, "perf") : "");
  const rows = $derived(table ? table.rows.filter((r) => !only || only.includes(r.slot)) : []);
  // a slot answered wrong, else the slot a sentence asked for
  const rowClass = (slot: Slot): string | undefined => {
    const res = results?.[slot];
    return res && !res.ok ? "missed" : slot === need && !perf ? "need" : undefined;
  };
</script>

{#if table}<div class="fbox">
    <p class="forms-h">{t(past ? "forms.pret" : "forms.title")}</p>
    <table class="ftable">
      <tbody>
        {#each rows as r (r.slot)}<tr class={rowClass(r.slot)}>
            <th scope="row" lang="de">{r.label}</th><td class="ff" lang="de" aria-label={r.form}>
              {#if table.plain}{r.parts
                  .map((p) => p.t)
                  .join("")}{:else}{#each r.parts as p, i (i)}{#if p.k === "irr"}<mark class="fi">
                      {p.t}
                    </mark>{:else if p.k === "end"}<span class="fe">{p.t}</span>{:else if p.k === "miss"}<span
                      class="fm"
                      data-m={p.m}
                      aria-hidden="true"
                    ></span>{:else}{p.t}{/if}{/each}{/if}
            </td>{#if results}{#if !results[r.slot]}<td></td>{:else if results[r.slot]?.ok}<td class="fres ok">
                  <Icon name="check" />
                </td>{:else}<td class="fres bad">
                  {#if results[r.slot]?.given}<s lang="de">{results[r.slot]?.given}</s>{:else}<Icon name="cross" />{/if}
                </td>{/if}{/if}
          </tr>{/each}{#if perfekt}<tr class="perf{perf ? ' need' : ''}">
            <th scope="row" lang="de">{t("forms.perfekt")}</th><td class="ff" lang="de">{perfekt}</td>{#if results}<td
              ></td>{/if}
          </tr>{/if}
      </tbody>
    </table>
  </div>{/if}

<style>
  .fbox {
    display: flex;
    flex-direction: column;
    gap: var(--gap-xs);
    min-width: 0;
  }
  /* global, so app.css's .card p (margin: 0) still wins on a card, as a scoped selector would outweigh it */
  :global(.forms-h) {
    margin: 4px 0 0;
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--muted);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .ftable {
    border-collapse: collapse;
    width: 100%;
  }
  .ftable th,
  .ftable td {
    padding: 15px 0 3px; /* room above a form for the letters of the regular form it lacks (.fm) */
    border-top: 0.5px solid var(--line);
    vertical-align: baseline;
    text-align: left;
  }
  .ftable tr:first-child th,
  .ftable tr:first-child td {
    border-top: 0;
  }
  .ftable th {
    width: 1%;
    padding-right: 14px;
    white-space: nowrap;
    font-weight: 500;
    font-size: var(--text-m);
    color: var(--muted);
  }
  .ftable .ff {
    font: 700 20px/1.25 var(--round);
    overflow-wrap: anywhere;
  }
  .fe {
    color: var(--muted);
    font-weight: 500;
  }
  mark.fi {
    padding: 0 1px;
    border-radius: 4px;
    background: var(--accent-soft);
    color: var(--accent);
  }
  /* where the regular form has more letters (ha|st, kann|): an empty inline anchor that takes no space, the
     letters drawn struck through above the join, a thin tick pointing down to it; the word itself is untouched */
  .fm {
    position: relative;
  }
  .fm::before,
  .fm::after {
    position: absolute;
    left: 0;
    pointer-events: none;
  }
  .fm::before {
    content: attr(data-m);
    bottom: calc(100% + 0.2em);
    transform: translateX(-50%);
    font: 600 0.6em/1 var(--round);
    color: var(--accent);
    text-decoration: line-through;
    text-decoration-thickness: 1px;
    white-space: nowrap;
  }
  .fm::after {
    content: "";
    bottom: calc(100% - 0.14em);
    width: 1px;
    height: 0.3em;
    margin-left: -0.5px;
    background: var(--accent);
  }
  .ftable .fres {
    width: 1%;
    padding-left: 10px;
    white-space: nowrap;
    text-align: right;
    font: 600 16px/1.2 var(--round);
  }
  .fres :global(svg) {
    width: 18px;
    height: 18px;
    vertical-align: -3px;
    stroke-width: 2.4;
  }
  .fres.ok {
    color: var(--ok);
  }
  .fres.bad {
    color: var(--bad);
  }
  /* the row a sentence asked for (feedback of a wrong sentence): a thin accent bar and the accent colour */
  .ftable tr.need th {
    padding-left: 8px;
    box-shadow: inset 3px 0 0 var(--accent);
  }
  .ftable tr.need th,
  .ftable tr.need .ff {
    color: var(--accent);
  }
  /* a past card's Perfekt after its Präteritum (DESIGN 16.3): set apart by a firmer line */
  .ftable tr.perf th,
  .ftable tr.perf td {
    border-top: 1px solid var(--muted);
  }
  .ftable tr.missed th,
  .ftable tr.missed .ff {
    color: var(--bad);
  }
</style>
