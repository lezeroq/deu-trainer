<script lang="ts">
  // A question before something that cannot be undone (app.js's confirmBox): the text, "yes" in red and "cancel".
  import { t } from "../i18n.svelte.ts";

  interface Props {
    text: string;
    yesAct: string;
    yesLabel: string;
    onyes: () => void;
    oncancel: () => void;
  }

  let { text, yesAct, yesLabel, onyes, oncancel }: Props = $props();
</script>

<div class="confirm" role="alert">
  <p>{text}</p>
  <div class="row-btns">
    <button type="button" class="btn danger" data-act={yesAct} onclick={onyes}>{yesLabel}</button><button
      type="button"
      class="btn"
      data-act="confirm-cancel"
      onclick={oncancel}
    >
      {t("cancel")}
    </button>
  </div>
</div>
