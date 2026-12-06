<script lang="ts">
  // der / die / das where an exercise asks the article too (app.js's articlePicker, levels 3, 4 and 5a): the one
  // picked is on; once answered the right one turns green and a wrong pick red.
  import type { RunView } from "../../app/run.ts";
  import * as X from "../../domain/exercises.ts";
  import type { Article } from "../../domain/types.ts";
  import { dropFocus } from "../actions/focus.ts";
  import { useUi } from "../context.ts";
  import { t } from "../i18n.svelte.ts";

  interface Props {
    view: RunView;
  }

  let { view }: Props = $props();
  const { app } = useUi();
  // the button's state over the exercise's pick (read from the view at every change)
  const artClass = (v: RunView, a: Article): string => {
    const ex = v.ex!;
    let cls = ex.article === a ? " on" : "";
    if (v.fb && X.articleRight(ex.word, a)) cls += " ok";
    else if (v.fb && ex.article === a) cls += " bad";
    return cls;
  };
  // A pick draws the screen anew in app.js: with a typed answer the field gets the focus back with its text (also
  // when the same article is picked again), with the letters (levels 3 and 4) the focus is left on nothing.
  function pick(a: Article): void {
    const open = !view.fb;
    app.run.article(a);
    if (!open) return;
    const field = document.getElementById("answer");
    if (field) field.focus();
    else dropFocus();
  }
</script>

{#if view.ex?.askArticle}<div class="articles" role="group" aria-label={t("ex.article")}>
    {#each X.ARTICLES as a (a)}<button
        type="button"
        class="art{artClass(view, a)}"
        data-act="article"
        data-a={a}
        aria-pressed={view.ex.article === a}
        lang="de"
        onclick={() => pick(a)}
      >
        {a}
      </button>{/each}
  </div>{/if}
