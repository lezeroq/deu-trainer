<script lang="ts">
  // The banner of a new version: its button takes it (DESIGN 19): the waiting version takes over, or the full update.
  // It stands in the page above the screen's header, in the header's colour, and pays for the notch in its place
  // (--inset-top, App.svelte).
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";

  interface Props {
    show: boolean;
  }

  let { show }: Props = $props();
  const { app } = useUi();
</script>

<div class="update" id="update" hidden={!show}>
  {#if show}<div class="card">
      <span>{t("update.text")}</span><button
        type="button"
        class="btn small primary"
        data-act="update-reload"
        onclick={() => void app.shell.applyUpdate()}
      >
        {t("update.reload")}
      </button>
    </div>{/if}
</div>

<style>
  .update {
    width: 100%;
    max-width: 680px;
    margin: 0 auto;
    padding: calc(env(safe-area-inset-top) + 8px) var(--gutter-r) 0 var(--gutter-l);
    background: var(--header);
  }
  .card {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--gap-l);
    padding: 10px 10px 10px 20px;
    border-radius: var(--radius-card);
    background: var(--surface);
    font-weight: 700;
    font-size: var(--text-m);
  }
</style>
