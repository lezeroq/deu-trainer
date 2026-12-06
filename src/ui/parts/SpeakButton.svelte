<script lang="ts">
  // A speak button (app.js's speakBtn): the German voice says `text`. The parent draws it only when there is a voice
  // (ShellView.voice).
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";
  import Icon from "./Icon.svelte";

  interface Props {
    text: string;
    cls?: string;
  }

  let { text, cls = "" }: Props = $props();
  const { app } = useUi();
</script>

<button
  type="button"
  class="icon-btn speak {cls}"
  data-act="speak"
  data-text={text}
  aria-label={t("speak.label")}
  onclick={() => app.shell.speak(text)}
>
  <Icon name="speaker" />
</button>
