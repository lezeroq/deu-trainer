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
  import KeysUnlock from "../parts/KeysUnlock.svelte";
  import ScreenHeader from "../parts/ScreenHeader.svelte";
  import SwitchRow from "../parts/SwitchRow.svelte";
  import { aiErrorText, kText, titleOf } from "../text.ts";

  const { app, version } = useUi();
  const s = app.settings.state;
  const shell = app.shell.state;
  const ai = app.ai.state;
  const THEMES: readonly Theme[] = ["system", "light", "dark"];

  let importField: HTMLInputElement | undefined = $state();
  // the AI key typed (DESIGN 23.6): never drawn back; `replacing` shows the field again over a saved key
  let keyText = $state("");
  let replacing = $state(false);
  let keyBad = $state(false);
  // the vault's new passphrase, twice (DESIGN 23.6)
  let pass1 = $state("");
  let pass2 = $state("");
  // the AI block: one line until tapped open (not stored)
  let aiOpen = $state(false);

  async function saveKey(): Promise<void> {
    keyBad = !(await app.ai.saveKey(keyText));
    if (keyBad) return;
    keyText = "";
    replacing = false;
  }

  async function setupPassphrase(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    if (!(await app.ai.setupPassphrase(pass1, pass2))) return;
    pass1 = "";
    pass2 = "";
  }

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
<section class="group ai">
  <h2>{t("set.ai")}</h2>
  <button type="button" class="ai-sum" data-act="ai-open" aria-expanded={aiOpen} onclick={() => (aiOpen = !aiOpen)}>
    <span>
      {$ai.providerTitle} · {$ai.modelTitle} · {!$ai.stored ? t("set.ai.noKey") : t("set.ai.left", { n: $ai.left })}
    </span><Icon name="right" />
  </button>
  {#if aiOpen}{@render aiBlock()}{/if}
</section>
{#snippet aiBlock()}
  {#if $ai.providers.length > 1}<p class="label">{t("set.ai.provider")}</p>
    <div class="seg" role="group">
      {#each $ai.providers as p (p.id)}<button
          type="button"
          class="seg-btn"
          data-act="ai-provider"
          data-v={p.id}
          aria-pressed={$ai.provider === p.id}
          onclick={() => act(() => app.ai.setProvider(p.id))}
        >
          {p.title}
        </button>{/each}
    </div>{:else}<p class="note">{t("set.ai.provider")}: {$ai.providers[0]?.title}</p>{/if}
  <label class="label" for="ai-model">{t("set.ai.model")}</label>
  <select id="ai-model" class="field" value={$ai.model} onchange={(e) => app.ai.setModel(e.currentTarget.value)}>
    {#each $ai.models as m (m.id)}<option value={m.id}>{m.title}</option>{/each}
  </select>
  <label class="label" for="ai-key">{t("set.ai.key")}</label>
  {#if $ai.vault.method}<p class="note" data-hook="keys-state">
      {t($ai.vault.open ? "keys.open" : "keys.closed", { names: $ai.vault.names })}
    </p>{/if}
  {#if $ai.vault.broken}<p class="note bad" data-hook="keys-broken">
      {t("keys.broken")}
    </p>{:else if $ai.unlock}<KeysUnlock
      method={$ai.unlock}
      busy={$ai.busy}
      msg={$ai.msg}
      onunlock={(p) => void app.ai.unlock(p)}
    />{:else if $ai.pending !== null}<p class="note" data-hook="keys-pending">
      {t("keys.pending", { tail: $ai.pending })}
    </p>
    <div class="row-btns">
      <button
        type="button"
        class="btn small danger-outline"
        data-act="ai-key-delete"
        disabled={$ai.busy}
        onclick={() => void app.ai.deleteKey()}
      >
        {t("set.ai.delete")}
      </button>
    </div>{:else if $ai.key !== null && !replacing}<p class="note" data-hook="ai-key-saved">
      {t("set.ai.saved", { tail: $ai.key })}
    </p>
    <div class="row-btns">
      <button type="button" class="btn small" data-act="ai-key-replace" onclick={() => (replacing = true)}>
        {t("set.ai.replace")}
      </button>
      <button
        type="button"
        class="btn small danger-outline"
        data-act="ai-key-delete"
        disabled={$ai.busy}
        onclick={() => void app.ai.deleteKey()}
      >
        {t("set.ai.delete")}
      </button>
    </div>{:else}<form
      class="key-row"
      onsubmit={(e) => {
        e.preventDefault();
        void saveKey();
      }}
    >
      <input
        id="ai-key"
        class="field"
        type="password"
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        bind:value={keyText}
        oninput={() => (keyBad = false)}
      />
      <button type="submit" class="btn small primary" data-act="ai-key-save" disabled={!keyText.trim() || $ai.busy}>
        {t("set.ai.save")}
      </button>
    </form>
    {#if keyBad}<p class="note bad">{t("set.ai.notKey")}</p>{/if}{/if}
  {#if $ai.confirmPasskey}<button
      type="button"
      class="btn primary"
      data-act="keys-confirm-passkey"
      disabled={$ai.busy}
      onclick={() => void app.ai.confirmPasskey()}
    >
      {t("keys.passkey.confirm")}
    </button>{:else if $ai.setup === "passkey"}<button
      type="button"
      class="btn primary"
      data-act="keys-setup-passkey"
      disabled={$ai.busy}
      onclick={() => void app.ai.setupPasskey()}
    >
      {t("keys.passkey.setup")}
    </button>{:else if $ai.setup === "passphrase"}<form class="stack" onsubmit={(e) => void setupPassphrase(e)}>
      <input type="text" name="username" autocomplete="username" value="AI keys" readonly hidden />
      <label class="label" for="keys-new">{t("keys.pass.new")}</label>
      <input id="keys-new" class="field" type="password" autocomplete="new-password" bind:value={pass1} />
      <label class="label" for="keys-again">{t("keys.pass.again")}</label>
      <input id="keys-again" class="field" type="password" autocomplete="new-password" bind:value={pass2} />
      <p class="note">{t("keys.pass.hint")}</p>
      <button type="submit" class="btn primary" data-act="keys-setup-pass" disabled={$ai.busy || !pass1}>
        {t("keys.protect")}
      </button>
    </form>{/if}
  {#if $ai.setup && $ai.msg}<p class="note bad" data-hook="keys-msg">{t($ai.msg)}</p>{/if}
  {#if $ai.vault.method || $ai.vault.broken}<button
      type="button"
      class="btn danger-outline"
      data-act="keys-ask-reset"
      onclick={() => act(() => app.ai.askReset())}
    >
      {t("keys.reset")}
    </button>
    {#if $ai.confirm}<Confirm
        text={t("keys.reset.q")}
        answers={[
          { label: t("confirm.yes"), look: "danger", act: "keys-reset", onpick: () => app.ai.reset() },
          { label: t("cancel"), act: "confirm-cancel", onpick: () => app.ai.askReset() },
        ]}
      />{/if}{/if}
  {#if $ai.key !== null}<button
      type="button"
      class="btn"
      data-act="ai-key-test"
      disabled={$ai.test === "busy"}
      onclick={() => void app.ai.testKey()}
    >
      {t("set.ai.test")}
    </button>
    {#if $ai.test === "ok"}<p class="note good" data-hook="ai-test">
        {t("set.ai.ok")}
      </p>{:else if $ai.test && $ai.test !== "busy"}<p class="note bad" data-hook="ai-test">
        {aiErrorText($ai.test)}
      </p>{/if}{/if}
  <p class="note">
    {t("set.ai.usage", {
      req: $ai.usage.req,
      rpd: $ai.usage.rpd,
      tok: kText($ai.usage.tok),
      tpd: kText($ai.usage.tpd),
    })}
  </p>
  <p class="note">{t("set.ai.estimate")}</p>
{/snippet}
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
    <button type="button" class="btn" data-act="go" data-tab="ailog" onclick={() => goTab(app, "ailog")}>
      {t("ailog.title")}<Icon name="right" />
    </button>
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
  /* ---------- AI: the model and the key ---------- */
  .field {
    width: 100%;
    min-height: 44px;
    padding: 8px 12px;
    border: 2px solid var(--line);
    border-radius: var(--radius-s);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
  }
  .ai-sum {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--gap-m);
    min-height: 44px;
    padding: 0;
    border: 0;
    background: none;
    text-align: left;
    font-weight: 700;
  }
  .ai-sum :global(svg) {
    flex: none;
    width: 20px;
    height: 20px;
    color: var(--muted);
    transition: transform 0.15s;
  }
  .ai-sum[aria-expanded="true"] :global(svg) {
    transform: rotate(90deg);
  }
  .key-row {
    display: flex;
    gap: var(--gap-s);
  }
  .note.bad {
    color: var(--bad);
  }
  .note.good {
    color: var(--ok);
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
