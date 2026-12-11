<script lang="ts">
  // The persons of a sitting as a row of chips: answered right or wrong, the one asked now, the ones to come. The
  // answers grow in place (`ex.sit.results`), so each chip reads them through the view.
  import type { RunView } from "../../app/run.ts";
  import { t } from "../i18n.svelte.ts";
  import { slotLabel } from "../text.ts";

  interface Props {
    view: RunView;
  }

  let { view }: Props = $props();
  // a chip's state: its answer, else whether it is asked now
  const chipClass = (v: RunView, i: number): string => {
    const ex = v.ex;
    if (ex?.screen !== "fc" && ex?.screen !== "ft") return "";
    const r = ex.sit.results[i];
    return r ? (r.ok ? " ok" : " bad") : i === ex.sit.i ? " cur" : "";
  };
</script>

{#if view.ex?.screen === "fc" || view.ex?.screen === "ft"}<ol class="sitbar" aria-label={t("level.fc")}>
    {#each view.ex.sit.slots as slot, i (i)}<li class="chip{chipClass(view, i)}" lang="de">{slotLabel(slot)}</li>{/each}
  </ol>{/if}

<style>
  /* sittings: the persons asked, one round chip each; an answered one has its mark's fill and shape */
  .sitbar {
    list-style: none;
    display: flex;
    flex-wrap: wrap;
    gap: var(--gap-s);
    margin: 2px 0;
    padding: 0;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 4px 12px;
    border-radius: var(--radius-pill);
    border: 2px solid transparent;
    background: var(--surface-2);
    color: var(--muted);
    font: 800 13.5px/1.3 var(--round);
  }
  .chip.cur {
    border-color: var(--accent);
    background: var(--surface);
    color: var(--ink);
  }
  .chip.ok {
    background: var(--ok-soft);
    color: var(--ok);
  }
  .chip.bad {
    background: var(--bad-soft);
    color: var(--bad);
  }
  .chip.ok::after,
  .chip.bad::after {
    content: "";
    width: 13px;
    height: 13px;
    background: currentColor;
    -webkit-mask: var(--ic-ok) center / contain no-repeat;
    mask: var(--ic-ok) center / contain no-repeat;
  }
  .chip.bad::after {
    -webkit-mask-image: var(--ic-bad);
    mask-image: var(--ic-bad);
  }
</style>
