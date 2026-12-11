<script lang="ts">
  // The badge over an exercise: a drill's topic, RANDOM with the level, the level and its name, or the article
  // exercise. On the exercise screen it is the prompt card's tab, in the tab's colour (Exercise.svelte).
  import type { Badge } from "../../app/feedback.ts";
  import { badgeText } from "../text.ts";

  interface Props {
    badge: Badge;
  }

  let { badge }: Props = $props();
</script>

<span class="badge lv">{badgeText(badge)}</span>
