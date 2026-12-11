<script lang="ts">
  // The window of the first start: the default sets with their size, one button that switches them on, a close button.
  import type { Title } from "../../domain/types.ts";
  import { toTop } from "../actions/nav.ts";
  import { useUi } from "../context.ts";
  import { t, tn } from "../i18n.svelte.ts";
  import { titleOf } from "../text.ts";
  import Icon from "./Icon.svelte";

  interface Props {
    sets: { id: string; title: Title; count: number }[];
  }

  let { sets }: Props = $props();
  const { app } = useUi();

  async function on(): Promise<void> {
    await app.shell.welcomeOn();
    toTop();
  }
  function close(): void {
    app.shell.welcomeClose();
    toTop();
  }
</script>

<!-- the window is a section with the role of a dialog -->
<!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->
<section class="card welcome" role="dialog" aria-modal="true" aria-labelledby="welcome-title">
  <button type="button" class="icon-btn welcome-x" data-act="welcome-close" aria-label={t("close")} onclick={close}>
    <Icon name="close" />
  </button>
  <h2 id="welcome-title">{t("app.title")}</h2>
  {#each sets as e (e.id)}<p class="welcome-set"><b>{titleOf(e.title, e.id)}</b> · {tn("words", e.count)}</p>{/each}
  <button type="button" class="btn primary" data-act="welcome-on" onclick={on}>{t("welcome.on")}</button>
</section>

<style>
  /* a card whose title sits on a band of the header colour, as the screens' headers do */
  .welcome {
    position: relative;
    width: min(100%, 420px);
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 0 20px 20px;
    overflow: hidden;
    text-align: center;
    animation: up 0.18s ease-out;
  }
  .welcome h2 {
    margin: 0 -20px 4px;
    padding: 30px 64px 26px;
    background: var(--header);
    color: var(--header-ink);
    font: 800 24px/1.2 var(--round);
  }
  .welcome-set {
    margin: 0;
    font-size: var(--text-l);
  }
  .welcome-set b {
    font-weight: 800;
  }
  .welcome .btn {
    min-height: 56px;
    font: 800 17px/1.2 var(--round);
  }
  .welcome-x {
    position: absolute;
    top: 12px;
    right: 12px;
    background: var(--back-pill);
    color: var(--header-ink);
  }
</style>
