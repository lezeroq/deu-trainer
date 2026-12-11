<script lang="ts">
  // Settings: the sets that are on with the way to Sets, the exercise switches and the review target, the language and
  // the theme, the data (export, import, reset with its question), with ?debug the clock and test helpers, and About
  // with the version and the button that asks the server for a newer one (DESIGN 19). A language or theme picked shows
  // at once: App applies both from the shell's view.
  import { LANG_IDS } from "../../domain/types.ts";
  import type { Theme } from "../../domain/types.ts";
  import { LANGS } from "../../i18n/i18n.ts";
  import { saveExport } from "../actions/files.ts";
  import { dropFocus } from "../actions/focus.ts";
  import { goTab, toTop } from "../actions/nav.ts";
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";
  import Confirm from "../parts/Confirm.svelte";
  import Icon from "../parts/Icon.svelte";
  import ScreenHeader from "../parts/ScreenHeader.svelte";
  import SwitchRow from "../parts/SwitchRow.svelte";
  import { titleOf } from "../text.ts";

  const { app, version } = useUi();
  const s = app.settings.state;
  const shell = app.shell.state;
  const THEMES: readonly Theme[] = ["system", "light", "dark"];

  let importField: HTMLInputElement | undefined = $state();

  // A segment button, the reset question and the debug buttons: the screen is drawn anew, which lets go of the focus
  // (Enter would ask again, or move the clock another day). Export and the switches keep it: no redraw follows them.
  function act(cmd: () => void): void {
    cmd();
    dropFocus();
  }

  // The file picked for an import: the field is emptied, so the same file can be picked again. A backup taken in draws
  // from the top; a refused one (only a toast) leaves the page where it
  // is.
  async function importFile(field: HTMLInputElement): Promise<void> {
    const file = field.files?.[0];
    if (!file) return;
    field.value = "";
    await app.settings.importFile(file);
    const code = $shell.toast?.code;
    if (code === "set.import.ok" || code === "set.import.sets" || code === "set.import.noDb") {
      dropFocus();
      toTop();
    }
  }
</script>

<ScreenHeader title={t("tab.settings")} />
<section class="group">
  <h2>{t("set.sets")}</h2>
  <ul class="set-summary">
    {#each $s.setsOn as set (set.id)}<li>{titleOf(set.title, set.id)}</li>{/each}
  </ul>
  <button type="button" class="btn wide" data-act="go" data-tab="sets" onclick={() => goTab(app, "sets")}>
    {t("sets.open")}<Icon name="right" />
  </button>
</section>
<section class="group">
  <h2>{t("set.learning")}</h2>
  <SwitchRow
    id="set-forgive-article"
    label={t("set.forgiveArticle")}
    note={t("set.forgiveArticle.note")}
    on={$s.forgiveArticle}
    onchange={(on) => app.settings.setForgiveArticle(on)}
  />
  <SwitchRow
    id="set-autoplay"
    label={t("set.autoplay")}
    note={$s.voice ? t("set.autoplay.note") : t("set.autoplay.none")}
    on={$s.autoplay}
    disabled={!$s.voice}
    onchange={(on) => app.settings.setAutoplay(on)}
  />
  <p class="label">{t("set.retention")}</p>
  <div class="seg" role="group">
    {#each $s.targets as v (v)}<button
        type="button"
        class="seg-btn"
        data-act="set-retention"
        data-v={v}
        aria-pressed={$s.retention === v}
        onclick={() => act(() => app.settings.setRetention(v))}
      >
        {t("set.retention.v", { n: Math.round(v * 100) })}
      </button>{/each}
  </div>
</section>
<section class="group">
  <h2>{t("set.language")}</h2>
  <div class="seg" role="group">
    {#each LANG_IDS as k (k)}<button
        type="button"
        class="seg-btn"
        data-act="set-lang"
        data-v={k}
        aria-pressed={$s.lang === k}
        lang={k}
        onclick={() => act(() => app.settings.setLang(k))}
      >
        {LANGS[k].name}
      </button>{/each}
  </div>
</section>
<section class="group">
  <h2>{t("set.theme")}</h2>
  <div class="seg" role="group">
    {#each THEMES as k (k)}<button
        type="button"
        class="seg-btn"
        data-act="set-theme"
        data-v={k}
        aria-pressed={$s.theme === k}
        onclick={() => act(() => app.settings.setTheme(k))}
      >
        {t(`theme.${k}`)}
      </button>{/each}
  </div>
</section>
<section class="group">
  <h2>{t("set.data")}</h2>
  <p class="note">{t("set.data.note")}</p>
  <div class="stack">
    <button type="button" class="btn" data-act="export" onclick={() => void saveExport(app.settings.exportFile())}>
      {t("set.export")}
    </button>
    <button type="button" class="btn" data-act="import" onclick={() => importField?.click()}>{t("set.import")}</button>
    <input
      type="file"
      id="import-file"
      accept="application/json,.json"
      hidden
      bind:this={importField}
      onchange={(e) => void importFile(e.currentTarget)}
    />
    <button
      type="button"
      class="btn danger-outline"
      data-act="ask-reset"
      onclick={() => act(() => app.settings.askReset())}
    >
      {t("set.reset")}
    </button>
    {#if $s.confirmReset}<Confirm
        text={t("confirm.reset")}
        answers={[
          { label: t("confirm.yes"), look: "danger", act: "reset-do", onpick: () => app.settings.reset() },
          { label: t("cancel"), act: "confirm-cancel", onpick: () => app.settings.cancelReset() },
        ]}
      />{/if}
  </div>
</section>
{#if $s.debug}<section class="group debug">
    <h2>{t("debug.title")}</h2>
    <p class="note">{t("debug.shift", { n: $s.debug.shift, today: $s.debug.today })}</p>
    <div class="row-btns">
      <button type="button" class="btn small" data-act="debug-day" onclick={() => act(() => app.debug?.shiftDays(1))}>
        {t("debug.plusDay")}
      </button>
      <button type="button" class="btn small" data-act="debug-rest" onclick={() => act(() => app.debug?.restAll())}>
        {t("debug.restAll")}
      </button>
      <button
        type="button"
        class="btn small"
        data-act="debug-history"
        onclick={() => act(() => app.debug?.fakeHistory())}
      >
        {t("debug.history")}
      </button>
    </div>
  </section>{/if}
<section class="group about">
  <h2>{t("about.title")}</h2>
  <p class="note">{t("about.source")}</p>
  <p class="note">{t("about.licence")}</p>
  <p class="note">{t("about.schedule")}</p>
  <p class="note">{t("about.font")}</p>
  <p class="note">{t("about.privacy")}</p>
  <p class="note mono">
    {$shell.server
      ? t("about.versionNew", { v: version, s: $shell.server })
      : t("about.version", { v: version })}<button
      type="button"
      class="recheck"
      data-act="update-check"
      aria-label={t("update.check")}
      title={t("update.check")}
      disabled={$shell.checking}
      onclick={() => void app.shell.checkUpdate()}
    >
      <Icon name="reload" />
    </button>
  </p>
</section>

<style>
  /* rows of a group (the switches, the review target) split by dashed rules */
  .group > :global(.switch-row + .switch-row),
  .group > :global(.switch-row + .label) {
    margin-top: 0;
    padding-top: 12px;
    border-top: 2px dashed var(--dash);
  }
  .group > :global(.switch-row b) {
    font-weight: 700;
  }
  /* ---------- word sets (Settings → Sets) ---------- */
  .set-summary {
    margin: 0;
    padding: 0 0 0 18px;
    overflow-wrap: anywhere;
  }
  .group > .btn :global(svg) {
    width: 20px;
    height: 20px;
    margin-left: auto;
  }
  .group > .btn {
    justify-content: flex-start;
  }
  /* ---------- About: the round arrow after the version, the height of its text ---------- */
  /* The padding widens the tap area; the margins as large take it back, so the line keeps its height and the arrow
     sits a third of the text's height after the version. */
  .recheck {
    display: inline-flex;
    vertical-align: -0.15em;
    padding: 10px;
    margin: -10px -10px -10px calc(0.35em - 10px);
    border: 0;
    border-radius: 50%;
    background: none;
    color: var(--accent);
  }
  .recheck :global(svg) {
    width: 1em;
    height: 1em;
  }
  .recheck:disabled {
    color: var(--muted);
    cursor: default;
  }
  .recheck:disabled :global(svg) {
    animation: turn 0.9s linear infinite;
  }
  @keyframes turn {
    to {
      transform: rotate(360deg);
    }
  }
</style>
