<script lang="ts">
  // The AI's check of a speaking card (DESIGN 23.3, 23.8): right or not, the learner's own sentence with the words the
  // corrected sentence changes struck and its words after them (`markMine`), the translation of the corrected
  // sentence, the more natural version when the AI has one, each mistake as "was → fix" with why and a small table of
  // the form, the exam tips, and on "You ask" the AI's own answer. Every German word is tappable (TapText) but a struck
  // one.
  import type { Checked } from "../../domain/speak.ts";
  import { markMine } from "../../domain/speak.ts";
  import { t } from "../i18n.svelte.ts";
  import Icon from "./Icon.svelte";
  import TapText from "./TapText.svelte";

  interface Props {
    result: Checked;
    mine: string;
  }

  let { result, mine }: Props = $props();
  const line = $derived(markMine(mine, result));
</script>

<section class="card sres" data-ok={result.ok ? "1" : "0"}>
  <p class="verdict" class:ok={result.ok}>
    <Icon name={result.ok ? "check" : "cross"} />{result.ok ? t("speak.right") : t("speak.wrong")}
  </p>
  <p class="fixed mine{line.mark ? ` m-${line.mark}` : ''}">
    {#each line.segs as seg, i (i)}{#if "fix" in seg}{#if seg.was}<s lang="de">{seg.was}</s>{/if}
        {#if seg.fix}<b><TapText text={seg.fix} /></b>{/if}{:else}<TapText text={seg.text} />{/if}{/each}
  </p>
  {#if result.ru}<p class="ru" lang="ru">{result.ru}</p>{/if}
  {#if result.natural}<div class="natural">
      <h3>{t("speak.natural")}</h3>
      <p class="nat"><TapText text={result.natural.de} gl={result.natural.gl} /></p>
      <p class="ru" lang="ru">{result.natural.ru}</p>
    </div>{/if}
  {#if result.mistakes.length}<h3>{t("speak.mistakes")}</h3>
    <ul class="list">
      {#each result.mistakes as m, i (i)}<li>
          <p class="fix">
            {#if m.was}<s><TapText text={m.was} /></s> →
            {/if}<b><TapText text={m.fix} /></b>
          </p>
          <p class="ru" lang="ru">{m.why}</p>
          {#if m.table}<table class="mini" lang="de">
              <thead>
                <tr>
                  {#each m.table.head as h, j (j)}<th>{h}</th>{/each}
                </tr>
              </thead>
              <tbody>
                {#each m.table.rows as r, j (j)}<tr>
                    {#each r as cell, k (k)}<td>{cell}</td>{/each}
                  </tr>{/each}
              </tbody>
            </table>{/if}
        </li>{/each}
    </ul>{/if}
  {#if result.tips.length}<h3>{t("speak.tips")}</h3>
    <ul class="list">
      {#each result.tips as tip, i (i)}<li>
          <p class="ru" lang="ru">{tip.ru}</p>
          {#if tip.de}<p><TapText text={tip.de} /></p>{/if}
        </li>{/each}
    </ul>{/if}
  {#if result.reply}<h3 lang="de">{t("speak.reply")}</h3>
    <p class="fixed"><TapText text={result.reply.de} gl={result.reply.gl} /></p>
    <p class="ru" lang="ru">{result.reply.ru}</p>{/if}
</section>

<style>
  .sres {
    display: flex;
    flex-direction: column;
    gap: var(--gap-s);
    overflow-wrap: anywhere;
  }
  .verdict {
    display: flex;
    align-items: center;
    gap: var(--gap-s);
    font: 800 19px/1.25 var(--round);
    color: var(--bad);
  }
  .verdict.ok {
    color: var(--ok);
  }
  .verdict :global(svg) {
    width: 22px;
    height: 22px;
    stroke-width: 2.6;
  }
  .fixed {
    font-size: var(--text-l);
    font-weight: 600;
    line-height: 1.45;
  }
  .ru {
    color: var(--muted);
  }
  .natural {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .nat {
    font-weight: 600;
  }
  h3 {
    margin: 10px 0 0;
    font: 800 var(--text-m) / 1.3 var(--round);
  }
  .list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: var(--gap-m);
  }
  .list > li {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  /* the learner's sentence: green when right, orange with only content mistakes; a grammar mistake's words red and
     struck (not by colour alone), its fix green after them */
  .mine.m-ok {
    color: var(--ok);
  }
  .mine.m-warn {
    color: var(--warn);
  }
  .mine s {
    color: var(--bad);
  }
  .mine b {
    color: var(--ok);
  }
  .fix s {
    color: var(--bad);
  }
  .fix b {
    color: var(--ok);
  }
  .mini {
    margin-top: 4px;
    border-collapse: collapse;
    font-size: var(--text-s);
  }
  .mini th,
  .mini td {
    padding: 3px 10px 3px 0;
    text-align: left;
    border-bottom: 1px dashed var(--dash);
  }
  .mini th {
    color: var(--muted);
    font-weight: 700;
  }
</style>
