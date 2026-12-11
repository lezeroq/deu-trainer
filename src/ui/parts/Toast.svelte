<script lang="ts">
  // The toast: a short message at the bottom; one with an undo has its button and takes taps while it shows. Hidden, it
  // keeps the last message as it fades out, but no button: the undo has gone with it, and nothing hidden stays in the
  // tab order (DESIGN 21).
  import type { Toast } from "../../app/codes.ts";
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";
  import { toastText } from "../text.ts";

  interface Props {
    toast: Toast | null;
  }

  let { toast }: Props = $props();
  const { app } = useUi();
  // the toast shown, else the last one
  let last = $state<Toast | null>(null);
  $effect.pre(() => {
    if (toast) last = toast;
  });
</script>

<div class="toast" id="toast" role="status" aria-live="polite" class:show={!!toast} class:has-action={!!toast?.undo}>
  {#if last}<span>{toastText(last)}</span>{#if toast?.undo === "known"}<button
        type="button"
        class="toast-btn"
        data-act="undo-known"
        onclick={() => app.run.undoKnown()}
      >
        {t("undo")}
      </button>{:else if toast?.undo === "reset"}<button
        type="button"
        class="toast-btn"
        data-act="undo-reset"
        onclick={() => app.words.undoReset()}
      >
        {t("undo")}
      </button>{:else if toast?.undo === "snooze"}<button
        type="button"
        class="toast-btn"
        data-act="undo-snooze"
        onclick={() => app.run.undoSnooze()}
      >
        {t("undo")}
      </button>{/if}{/if}
</div>

<style>
  .toast {
    position: fixed;
    left: 50%;
    bottom: calc(var(--tabbar) + env(safe-area-inset-bottom) + 16px);
    z-index: 50;
    transform: translate(-50%, 20px);
    opacity: 0;
    pointer-events: none;
    padding: 12px 20px;
    border-radius: 24px;
    background: var(--ink);
    color: var(--bg);
    font-weight: 700;
    font-size: var(--text-m);
    transition:
      opacity 0.2s,
      transform 0.2s;
    max-width: calc(100% - 32px);
    text-align: center;
  }
  .toast.show {
    opacity: 1;
    transform: translate(-50%, 0);
  }
  .toast.has-action {
    display: flex;
    align-items: center;
    gap: var(--gap-xl);
    padding: 6px 6px 6px 20px;
    width: max-content;
    text-align: left;
  }
  .toast.show.has-action {
    pointer-events: auto;
  }
  .toast-btn {
    flex: none;
    min-height: 40px;
    padding: 0 16px;
    border: 0;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--bg) 18%, transparent);
    color: var(--bg);
    font-weight: 700;
  }
  :global(body.focus) .toast {
    bottom: calc(env(safe-area-inset-bottom) + 84px);
  }
</style>
