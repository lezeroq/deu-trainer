<script lang="ts">
  import type { App } from "../app/app.ts";

  // the placeholder until the shell (phase 5's next task); main.ts mounts it into <body>
  interface Props {
    app: App;
    version: string;
  }

  let { version }: Props = $props();
</script>

<main>
  <h1>deu-trainer</h1>
  <p>{version}</p>
</main>
