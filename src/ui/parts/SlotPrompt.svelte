<script lang="ts">
  // "du ___ (sein)": the person asked, the gap, the infinitive. The forms choice fills the gap once the right form is
  // shown, a drill after any answer; a drill's right answer turns it green.
  import type { RunView } from "../../app/run.ts";
  import { infinitiveText, slotLabel } from "../text.ts";

  interface Props {
    view: RunView;
  }

  let { view }: Props = $props();
  // the right form in the gap (read from the view at every change: `sit.shown` changes in place)
  const filled = (v: RunView): boolean => {
    const ex = v.ex;
    if (!ex) return false;
    const shown = ("sit" in ex && ex.sit.shown) || !!v.fb;
    return shown && (ex.screen === "fc" || v.mode === "drill");
  };
</script>

{#if view.ex?.screen === "fc" || view.ex?.screen === "ft" || view.ex?.screen === "fs"}<p class="fprompt" lang="de">
    <span class="fpron">{slotLabel(view.ex.slot)}</span>
    <span class="gap{view.fb?.quiet ? ' ok' : ''}">
      {#if filled(view)}{view.ex.target}{:else}&nbsp;{/if}
    </span>
    <span class="finf">{infinitiveText(view.ex.word)}</span>
  </p>{/if}

<style>
  .fprompt {
    margin: 0;
    font: 800 26px/1.3 var(--round);
    overflow-wrap: anywhere;
  }
  .fprompt .gap {
    display: inline-block;
    min-width: 3.5em;
    border-bottom: 3px solid var(--accent);
    color: var(--ok);
    line-height: 1.1;
    text-align: center;
  }
  .fprompt .finf {
    font-size: var(--text-l);
    font-weight: 700;
    color: var(--muted);
  }
  /* a drill's right answer: the ok fill and a check after the form */
  .fprompt .gap.ok {
    padding: 0 8px;
    border-radius: 10px 10px 0 0;
    border-bottom-color: var(--ok);
    background: var(--ok-soft);
  }
  .fprompt .gap.ok::after {
    content: "";
    display: inline-block;
    width: 0.7em;
    height: 0.7em;
    margin-left: 4px;
    background: currentColor;
    -webkit-mask: var(--ic-ok) center / contain no-repeat;
    mask: var(--ic-ok) center / contain no-repeat;
  }
</style>
