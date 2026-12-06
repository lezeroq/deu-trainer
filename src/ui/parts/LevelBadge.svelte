<script lang="ts">
  // The badge over an exercise (app.js's badge): a drill's topic and RANDOM stand out; the level and its name, or
  // the article exercise, are quiet.
  import type { Badge } from "../../app/feedback.ts";
  import { badgeText } from "../text.ts";

  interface Props {
    badge: Badge;
  }

  let { badge }: Props = $props();
</script>

<span class="badge lv{badge.kind === 'drill' || (badge.kind === 'level' && badge.random) ? ' new' : ''}">
  {badgeText(badge)}
</span>
