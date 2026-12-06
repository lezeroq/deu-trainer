<script lang="ts">
  // A line icon (app.js's ICON): 24×24, drawn with the text colour, hidden from assistive technology.
  import { ICONS } from "../icons.ts";
  import type { IconName } from "../icons.ts";

  interface Props {
    name: IconName;
  }

  let { name }: Props = $props();
</script>

<svg
  viewBox="0 0 24 24"
  width="24"
  height="24"
  fill="none"
  stroke="currentColor"
  stroke-width="1.8"
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
>
  {#each ICONS[name] as shape, i (i)}{#if "path" in shape}<path d={shape.path} />{:else}<circle
        cx={shape.circle[0]}
        cy={shape.circle[1]}
        r={shape.circle[2]}
      />{/if}{/each}
</svg>
