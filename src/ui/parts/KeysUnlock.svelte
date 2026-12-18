<script lang="ts">
  // The AI keys' unlock (DESIGN 23.6), on Settings and the speak screen: Face ID (the passkey) or the passphrase, and
  // why the last try failed. The passphrase form names its user "AI keys", so Passwords can fill it after Face ID.
  import type { KeysMsg } from "../../app/ai.ts";
  import { t } from "../i18n.svelte.ts";

  interface Props {
    method: "passkey" | "passphrase";
    busy: boolean;
    msg: KeysMsg | null;
    onunlock: (passphrase?: string) => void;
  }

  let { method, busy, msg, onunlock }: Props = $props();
  let pass = $state("");

  function onsubmit(e: SubmitEvent): void {
    e.preventDefault();
    onunlock(pass);
    pass = "";
  }
</script>

{#if method === "passkey"}<button
    type="button"
    class="btn primary"
    data-act="keys-unlock"
    disabled={busy}
    onclick={() => onunlock()}
  >
    {t("keys.passkey.unlock")}
  </button>{:else}<form class="key-row" {onsubmit}>
    <input type="text" name="username" autocomplete="username" value="AI keys" readonly hidden />
    <input
      id="keys-pass"
      class="keys-in"
      type="password"
      autocomplete="current-password"
      aria-label={t("keys.pass")}
      placeholder={t("keys.pass")}
      bind:value={pass}
    />
    <button type="submit" class="btn small primary" data-act="keys-unlock" disabled={busy || !pass}>
      {t("keys.unlock")}
    </button>
  </form>{/if}
{#if msg}<p class="note bad" data-hook="keys-msg">{t(msg)}</p>{/if}

<style>
  .key-row {
    display: flex;
    gap: var(--gap-s);
  }
  .keys-in {
    flex: 1;
    min-width: 0;
    min-height: 44px;
    padding: 8px 12px;
    border: 2px solid var(--line);
    border-radius: var(--radius-s);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
  }
  .note.bad {
    color: var(--bad);
  }
</style>
