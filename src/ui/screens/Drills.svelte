<script lang="ts">
  // The Drills screen (app.js's viewDrills, DESIGN 12.5): back to home, then one large button per topic with its
  // name, the words it covers and the items last answered wrong; a topic with too few items is disabled.
  import { goTab } from "../actions/nav.ts";
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";
  import Icon from "../parts/Icon.svelte";
  import { drillName, drillTopicText } from "../text.ts";

  const { app } = useUi();
  const s = app.home.drills;
</script>

<div class="subhead">
  <button type="button" class="back" data-act="go" data-tab="learn" onclick={() => goTab(app, "learn")}>
    <Icon name="left" /><span>{t("back")}</span>
  </button>
</div>
<div class="stack drills">
  {#each $s.topics as topic (topic.id)}<button
      type="button"
      class="btn big drill-topic"
      data-act="drill"
      data-topic={topic.id}
      disabled={!topic.open}
      onclick={() => app.run.startDrill(topic.id)}
    >
      <span>{drillName(topic.id)}</span><small>{drillTopicText(topic)}</small>
    </button>{/each}
</div>
