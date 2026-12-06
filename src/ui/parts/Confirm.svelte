<script lang="ts">
  // A question before something that cannot be undone or that replaces something (app.js's confirmBox, and the
  // questions of Sets): the text, then its answers in a row (`row-btns`) or one under another (`stack`). Each answer
  // is a button with its class after `btn` (`danger`, `danger-outline`, `primary`, none), its data-act and any
  // other data-* hook.
  interface Answer {
    label: string;
    look?: "danger" | "danger-outline" | "primary";
    act: string;
    hooks?: Record<`data-${string}`, string>;
    onpick: () => void;
  }

  interface Props {
    text: string;
    layout?: "row-btns" | "stack";
    answers: Answer[];
  }

  let { text, layout = "row-btns", answers }: Props = $props();
</script>

<div class="confirm" role="alert">
  <p>{text}</p>
  <div class={layout}>
    {#each answers as a (a.label)}<button
        type="button"
        class={a.look ? `btn ${a.look}` : "btn"}
        data-act={a.act}
        {...a.hooks}
        onclick={a.onpick}
      >
        {a.label}
      </button>{/each}
  </div>
</div>
