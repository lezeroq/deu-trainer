<script lang="ts">
  // The AI request log (DESIGN 23.5): back to Settings; the switch to log every attempt (else only the failed ones),
  // the filter (all or only errors), the entries as plain text, newest first, the failed ones red; Copy copies the
  // text shown, Clear empties the log.
  import { dropFocus } from "../actions/focus.ts";
  import { goTab } from "../actions/nav.ts";
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";
  import ScreenHeader from "../parts/ScreenHeader.svelte";
  import SwitchRow from "../parts/SwitchRow.svelte";

  const { app } = useUi();
  const log = app.ai.log;
  // Copy's answer on its button until the text changes: copied, or the browser refused
  let copied: "ok" | "fail" | null = $state(null);
  $effect(() => {
    void $log.text;
    copied = null;
  });

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText($log.text);
      copied = "ok";
    } catch {
      copied = "fail";
    }
  }
</script>

<ScreenHeader title={t("ailog.title")} back={{ act: "go", tab: "settings", go: () => goTab(app, "settings") }} />
<section class="group">
  <SwitchRow id="ailog-all" label={t("ailog.all")} on={$log.all} onchange={(on) => app.ai.setLogAll(on)} />
  <div class="seg" role="group">
    {#each [false, true] as v (v)}<button
        type="button"
        class="seg-btn"
        data-act="ailog-errors"
        data-v={String(v)}
        aria-pressed={$log.errors === v}
        onclick={() => {
          app.ai.setLogErrors(v);
          dropFocus();
        }}
      >
        {v ? t("ailog.errors") : t("ailog.every")}
      </button>{/each}
  </div>
  <div class="row">
    <button type="button" class="btn" data-act="ailog-copy" disabled={!$log.text} onclick={() => void copy()}>
      {copied === "ok" ? t("ailog.copied") : copied === "fail" ? t("ailog.copyFail") : t("ailog.copy")}
    </button>
    <button
      type="button"
      class="btn danger-outline"
      data-act="ailog-clear"
      disabled={!$log.entries.length}
      onclick={() => app.ai.clearLog()}
    >
      {t("ailog.clear")}
    </button>
  </div>
  {#if $log.entries.length}<div class="ailog">
      {#each $log.entries as e, i (i)}<p class:err={e.error}>{e.text}</p>{/each}
    </div>{:else}<p class="empty">{t("ailog.empty")}</p>{/if}
</section>

<style>
  .row {
    display: flex;
    gap: var(--gap-m);
  }
  .row .btn {
    flex: 1 1 0;
  }
  .ailog {
    margin: 0;
    padding: var(--gap-xl);
    overflow-x: auto;
    border-radius: var(--radius-m);
    background: var(--surface-2);
    font:
      500 12px/1.45 ui-monospace,
      SFMono-Regular,
      Menlo,
      Consolas,
      monospace;
    user-select: text;
  }
  .ailog p {
    margin: 0 0 1.45em;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .ailog p:last-child {
    margin: 0;
  }
  .err {
    color: var(--bad);
  }
</style>
