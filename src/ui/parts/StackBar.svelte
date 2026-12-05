<script lang="ts">
  // A set's words as one bar (app.js's stackBar): mastered, learned and learning as parts of the whole, the new
  // ones as the rest; with `legend`, the numbers under it.
  import type { Counts } from "../../app/catalog.ts";
  import { t } from "../i18n.svelte.ts";

  interface Props {
    counts: Counts;
    legend?: boolean;
  }

  let { counts: c, legend = true }: Props = $props();
  const w = (n: number): string => `${((n / Math.max(1, c.total)) * 100).toFixed(2)}%`;
</script>

<div
  class="segbar"
  role="img"
  aria-label={`${t("q.mastered")} ${c.mastered}, ${t("q.learned")} ${c.learned}, ${t("q.learning")} ${c.learning}, ${t("q.new")} ${c.fresh}`}
>
  <span class="s-mastered" style:width={w(c.mastered)}></span><span class="s-learned" style:width={w(c.learned)}
  ></span><span class="s-learning" style:width={w(c.learning)}></span>
</div>
{#if legend}<ul class="legend">
    <li><i class="sw s-mastered"></i>{t("q.mastered")} <b>{c.mastered}</b></li>
    <li><i class="sw s-learned"></i>{t("q.learned")} <b>{c.learned}</b></li>
    <li><i class="sw s-learning"></i>{t("q.learning")} <b>{c.learning}</b></li>
    <li><i class="sw s-new"></i>{t("q.new")} <b>{c.fresh}</b></li>
  </ul>{/if}
