// A screen's view as app.js drew it (its viewHome, viewStats): app.js wrote what it read into the screen when it
// drew it, which was when the screen opened, after a command started by a tap or a key (the toast's undo, a tab),
// after the ?debug clock or history and when the app came back to the foreground; not when a toast went, the update
// banner showed or the other sets loaded in the background, though every view of the app follows those too. So the
// screen keeps `view`, the view as drawn, and takes the newest one after a view that follows a tap, a key or the
// foreground, and after one whose content changed. `content` is what the view shows without what grows with every
// tap that draws nothing (the time spent): that is read when the screen is drawn, as app.js read it. `draws` counts
// the draws. A rune helper, not an action: called while a component is set up (its $state, $effect.pre and onMount
// belong to that component), beside context.ts and i18n.svelte.ts.
import { onMount, untrack } from "svelte";

export interface Drawn<V> {
  readonly view: V;
  readonly draws: number;
}

export function drawn<V>(view: () => V, content: () => string): Drawn<V> {
  let v = $state.raw(untrack(view));
  let draws = $state(0);
  let last: string | null = null; // the content last drawn
  let started = false; // a tap, a key or the foreground: the views it brings are drawn ones
  $effect.pre(() => {
    const now = content();
    if (now === last && !started) return;
    last = now;
    started = false;
    v = view();
    untrack(() => draws++);
  });
  // The views a tap, a key or the foreground brings come within the event (App's listeners and the buttons' run
  // before or after this one); the event's task ends after the effect above has run.
  onMount(() => {
    const start = (): void => {
      started = true;
      setTimeout(() => (started = false));
    };
    const back = (): void => {
      if (document.visibilityState === "visible") start();
    };
    document.addEventListener("click", start, true);
    document.addEventListener("keydown", start, true);
    document.addEventListener("visibilitychange", back);
    return () => {
      document.removeEventListener("click", start, true);
      document.removeEventListener("keydown", start, true);
      document.removeEventListener("visibilitychange", back);
    };
  });
  return {
    get view() {
      return v;
    },
    get draws() {
      return draws;
    },
  };
}
