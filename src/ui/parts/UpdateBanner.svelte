<script lang="ts">
  // The banner of a new version (app.js's showUpdate): its button takes it (DESIGN 19): the waiting version takes
  // over, or the full update.
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";

  interface Props {
    show: boolean;
  }

  let { show }: Props = $props();
  const { app } = useUi();
</script>

<div class="update" id="update" hidden={!show}>
  {#if show}<span>{t("update.text")}</span><button
      type="button"
      class="btn small primary"
      data-act="update-reload"
      onclick={() => void app.shell.applyUpdate()}
    >
      {t("update.reload")}
    </button>{/if}
</div>

<style>
  .update {
    position: fixed;
    left: var(--gutter-l);
    right: var(--gutter-r);
    top: calc(env(safe-area-inset-top) + 8px);
    z-index: 60;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--gap-l);
    padding: 10px 12px 10px 16px;
    border-radius: var(--radius-m);
    background: var(--surface);
    border: 1px solid var(--line);
    box-shadow: 0 6px 24px rgb(0 0 0 / 18%);
    font-weight: 600;
    font-size: var(--text-m);
  }
</style>
