<script lang="ts">
  // The Sets screen (app.js's viewSets, setBlock, presetBlocks and setsMsgHTML, DESIGN 10.6, with the set-*,
  // preset-add and sets-cancel actions and the set-link form): back to Settings; the message after an add, an
  // update or a delete, or the question before a replace; one card per set with its switch, its groups by order with
  // theirs, the problems of its file, and its file's address or its buttons (Resync or Update from a file, Delete
  // with its question); the preset sets not on the device; adding from a file or a link. The link field is the
  // learner's own (Decision 9): it shows the view's link when the screen is drawn and after a link is loaded.
  import type { Action } from "svelte/action";
  import { onDestroy } from "svelte";
  import { dropFocus } from "../actions/focus.ts";
  import { goTab, toTop } from "../actions/nav.ts";
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";
  import Confirm from "../parts/Confirm.svelte";
  import Icon from "../parts/Icon.svelte";
  import { learnedOf, problemText, setLineText, setsMessageText, titleOf } from "../text.ts";

  const { app } = useUi();
  const s = app.sets.state;

  let fileField: HTMLInputElement | undefined = $state();
  let linkField: HTMLInputElement | undefined = $state();
  // the set a file is picked for (app.js's ui.sets.updateId): null adds a set
  let updateId: string | null = null;
  let shown = true;
  onDestroy(() => (shown = false));

  // the link field shows the view's link when it is drawn; typing is the learner's own
  const seed: Action<HTMLInputElement, string> = (node, link) => {
    node.value = link;
  };

  // After a command of this screen (app.js's renderSets): the screen is drawn anew, so nothing on it keeps the focus
  // (a switch or a button pressed again with Space or Enter would act again); the page goes to its top while a
  // message or a question shows, so it is in view, else it stays where it is. Nothing moves once the learner has
  // left the screen.
  function settle(): void {
    if (!shown) return;
    dropFocus();
    const v = $s;
    const asked = v.blocks.some((b) => b.actions.kind === "added" && b.actions.confirmDelete);
    if (v.msg || v.replace || asked) toTop();
  }

  // A Resync or a preset's add: app.js drew the screen when the load started (the button busy) and when it ended.
  async function load(started: Promise<void>): Promise<void> {
    dropFocus();
    await started;
    settle();
  }

  function pickFile(expect: string | null): void {
    updateId = expect;
    fileField?.click();
  }

  // The file chosen (app.js's change on #set-file): the field is emptied, so the same file can be picked again.
  async function readFile(field: HTMLInputElement): Promise<void> {
    const file = field.files?.[0];
    if (!file) return;
    field.value = "";
    await app.sets.readFile(file, updateId);
    settle();
  }

  // The set-link form: the text in the field is loaded; the field then shows the view's link (empty after a set
  // was added from it). The form lets go of the focus at once, so the keyboard closes, as app.js's redraw of the
  // screen when the load started did.
  async function addLink(e: SubmitEvent & { currentTarget: HTMLFormElement }): Promise<void> {
    e.preventDefault();
    const field = linkField;
    if (!field) return;
    dropFocus();
    await app.sets.addLink(field.value);
    if (!shown) return;
    field.value = $s.link;
    settle();
  }
</script>

<div class="subhead">
  <button type="button" class="back" data-act="go" data-tab="settings" onclick={() => goTab(app, "settings")}>
    <Icon name="left" /><span>{t("back")}</span>
  </button>
</div>
<div id="sets-msg">
  {#if $s.msg}{@const m = setsMessageText($s.msg)}
    <div class="set-msg {$s.msg.ok ? 'good' : 'bad'}" role="status">
      <p>{m.text}</p>
      {#if m.list.length}<ul>
          {#each m.list as x, i (i)}<li>{x}</li>{/each}
        </ul>{/if}
    </div>{/if}{#if $s.replace}<Confirm
      text={t("sets.confirmReplace", { id: $s.replace })}
      answers={[
        {
          label: t("sets.replace"),
          look: "primary",
          act: "set-replace",
          onpick: () => void app.sets.replace().then(settle),
        },
        { label: t("cancel"), act: "sets-cancel", onpick: () => app.sets.cancel() },
      ]}
    />{/if}
</div>
{#each $s.blocks as b (b.id)}<section class="card set-block" data-set-block={b.id}>
    <label class="switch-row set-head">
      <span>
        <b>{titleOf(b.title, b.id)}</b><small>{setLineText(b.line)}</small>
      </span><input
        type="checkbox"
        class="switch"
        data-set={b.id}
        checked={b.on}
        disabled={b.disabled}
        aria-label={titleOf(b.title, b.id)}
        onchange={(e) => void app.sets.switchSet(b.id, e.currentTarget.checked).then(settle)}
      />
    </label>{#if b.problems}<div class="set-msg bad">
        <p>{t("sets.bad")}</p>
        <ul>
          {#each b.problems as p, i (i)}<li>{problemText(p)}</li>{/each}
        </ul>
      </div>{/if}{#if b.groups.length}<ul class="grows">
        {#each b.groups as g (g.key)}<li>
            <label class="switch-row group-row{g.disabled ? ' disabled' : ''}">
              <span class="gord" title={t("sets.orderLabel")}>{g.order}</span><span>
                <b>{titleOf(g.title, g.id)}</b><small>{learnedOf(g.counts)}</small>
              </span><input
                type="checkbox"
                class="switch"
                data-group={g.key}
                checked={g.on}
                disabled={g.disabled}
                aria-label={titleOf(g.title, g.id)}
                onchange={(e) => {
                  app.sets.switchGroup(g.key, e.currentTarget.checked);
                  settle();
                }}
              />
            </label>
          </li>{/each}
      </ul>{/if}{#if b.actions.kind === "builtin"}<p class="set-src">{b.actions.url}</p>{:else}<div
        class="row-btns set-actions"
      >
        {#if b.actions.resync}<button
            type="button"
            class="btn small"
            data-act="set-resync"
            data-set={b.id}
            disabled={b.actions.busy}
            onclick={() => void load(app.sets.resync(b.id))}
          >
            {t("sets.resync")}
          </button>{:else}<button
            type="button"
            class="btn small"
            data-act="set-update-file"
            data-set={b.id}
            disabled={b.actions.busy}
            onclick={() => pickFile(b.id)}
          >
            {t("sets.update")}
          </button>{/if}
        <button
          type="button"
          class="btn small danger-outline"
          data-act="set-ask-delete"
          data-set={b.id}
          onclick={() => {
            app.sets.askDelete(b.id);
            dropFocus(); // app.js drew the screen anew
          }}
        >
          {t("sets.delete")}
        </button>
      </div>
      {#if b.actions.confirmDelete}<Confirm
          text={t("sets.confirmDelete", { title: titleOf(b.title, b.id) })}
          layout="stack"
          answers={[
            {
              label: t("sets.deleteKeep"),
              look: "danger-outline",
              act: "set-delete",
              hooks: { "data-keep": "1" },
              onpick: () => void app.sets.delete(true).then(settle),
            },
            {
              label: t("sets.deleteAll"),
              look: "danger",
              act: "set-delete",
              hooks: { "data-keep": "0" },
              onpick: () => void app.sets.delete(false).then(settle),
            },
            { label: t("cancel"), act: "sets-cancel", onpick: () => app.sets.cancel() },
          ]}
        />{/if}{/if}
  </section>{/each}
{#each $s.presets as p (p.id)}<section class="card set-block" data-preset={p.id}>
    <div class="set-head">
      <span><b>{p.id}</b><small class="set-src">{p.url}</small></span>
    </div>
    <div class="row-btns set-actions">
      <button
        type="button"
        class="btn small primary"
        data-act="preset-add"
        data-set={p.id}
        disabled={!p.can}
        onclick={() => void load(app.sets.addPreset(p.id))}
      >
        {t("sets.presetAdd")}
      </button>
    </div>
  </section>{/each}
<section class="group">
  <h2>{t("sets.add")}</h2>
  {#if !$s.db}<p class="note warn-note">{t("sets.noDb")}</p>{/if}
  <div class="stack">
    <button
      type="button"
      class="btn"
      data-act="set-add-file"
      disabled={!$s.db || $s.busy}
      onclick={() => pickFile(null)}
    >
      {t("sets.addFile")}
    </button>
    <input
      type="file"
      id="set-file"
      accept="application/json,.json"
      hidden
      bind:this={fileField}
      onchange={(e) => void readFile(e.currentTarget)}
    />
    <form class="link-form" data-form="set-link" autocomplete="off" onsubmit={(e) => void addLink(e)}>
      <label class="label" for="set-link">{t("sets.addLink")}</label>
      <div class="link-row">
        <input
          id="set-link"
          class="search"
          type="text"
          inputmode="url"
          placeholder="https://github.com/…/kurs.json"
          aria-label={t("sets.link")}
          autocapitalize="off"
          autocomplete="off"
          autocorrect="off"
          spellcheck="false"
          disabled={!$s.db}
          use:seed={$s.link}
          bind:this={linkField}
          oninput={(e) => app.sets.typeLink(e.currentTarget.value)}
        />
        <button type="submit" class="btn primary" disabled={!$s.db || $s.busy}>{t("sets.link.add")}</button>
      </div>
    </form>
    <a class="btn ghost" href="set-format.txt" target="_blank" rel="noopener">{t("sets.format")}</a>
  </div>
</section>

<style>
  /* app.js drew this screen anew at every command, so the browser's scroll anchoring had nothing to hold: the page
     kept its scroll, and when a message above went (a Delete tapped further down) what was below moved up by its
     height. This screen changes in place, so none of its parts is an anchor and the page keeps its scroll too. */
  .subhead,
  #sets-msg,
  .set-block,
  .group {
    overflow-anchor: none;
  }
  .set-block {
    display: flex;
    flex-direction: column;
    gap: var(--gap-xs);
    min-width: 0;
  }
  .set-block .switch-row {
    padding: 4px 0;
  }
  .set-head b {
    font: 700 18px/1.25 var(--round);
    overflow-wrap: anywhere;
  }
  .set-head small,
  .group-row small {
    overflow-wrap: anywhere;
  }
  .grows {
    list-style: none;
    margin: 2px 0 0;
    padding: 0;
    border-top: 0.5px solid var(--line);
  }
  .grows li + li {
    border-top: 0.5px solid var(--line);
  }
  .switch-row.group-row {
    justify-content: flex-start;
    gap: var(--gap-xl);
    padding: 6px 0;
  }
  .group-row span:nth-child(2) {
    flex: 1 1 auto;
    overflow-wrap: anywhere;
  }
  .group-row b {
    font-weight: 600;
  }
  .switch-row .gord {
    flex: none;
    min-width: 40px;
    padding: 3px 6px;
    border-radius: 8px;
    background: var(--surface-2);
    color: var(--muted);
    font: 700 13px/1.2 var(--round);
    text-align: center;
    font-variant-numeric: tabular-nums;
  }
  .set-actions {
    margin-top: 8px;
  }
  .set-msg {
    padding: 12px 14px;
    border-radius: var(--radius-m);
    border: 1px solid var(--ok);
    background: var(--ok-soft);
    overflow-wrap: anywhere;
  }
  .set-msg.bad {
    border-color: var(--bad);
    background: var(--bad-soft);
  }
  .set-msg p {
    margin: 0;
    font-weight: 600;
  }
  .set-msg ul {
    margin: 6px 0 0;
    padding-left: 18px;
    font-size: var(--text-s);
  }
  #sets-msg:empty {
    display: none;
  }
  #sets-msg {
    display: flex;
    flex-direction: column;
    gap: var(--gap-l);
  }
  .link-form {
    display: flex;
    flex-direction: column;
    gap: var(--gap-s);
  }
  .link-form .label {
    margin: 4px 0 0;
  }
  .link-row {
    display: flex;
    gap: var(--gap-m);
  }
  .link-row .search {
    flex: 1 1 auto;
    min-width: 0;
    font-size: 16px;
  }
  .link-row .btn {
    flex: none;
  }
  .btn.ghost {
    border-color: transparent;
    background: none;
    color: var(--accent);
    text-decoration: none;
  }
  .warn-note {
    padding: 10px 12px;
    border-radius: var(--radius-s);
    background: var(--warn-soft);
    color: var(--warn);
  }
  /* the address a set comes from; global, so app.css's .card p (margin: 0) still wins on a built-in set's card, as a
     scoped selector would outweigh it */
  :global(.set-src) {
    display: block;
    margin: 6px 0 0;
    color: var(--muted);
    font-size: 13px;
    overflow-wrap: anywhere;
  }
</style>
