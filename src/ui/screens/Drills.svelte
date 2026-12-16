<script lang="ts">
  // The Drills screen: its header with the way back to home, then one large button per topic with its name, the words it covers and the items
  // last answered wrong; a topic with too few items is disabled. Last, speaking practice (DESIGN 23) with today's cards.
  import { goTab } from "../actions/nav.ts";
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";
  import ScreenHeader from "../parts/ScreenHeader.svelte";
  import { drillName, drillTopicText } from "../text.ts";

  const { app } = useUi();
  const s = app.home.drills;
</script>

<ScreenHeader title={t("drills.title")} back={{ act: "go", tab: "learn", go: () => goTab(app, "learn") }} />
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
  <button type="button" class="btn big drill-speak" data-act="go" data-tab="speak" onclick={() => goTab(app, "speak")}>
    <span>{t("drills.speak")}</span><small>{t("drills.speak.today", { n: $s.speak })}</small>
  </button>
</div>
