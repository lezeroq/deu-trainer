// The on-screen keyboard must not hide what is typed into (Decision 9 of the phase-5 plan, app.js's
// keepFieldVisible): when it opens (the visual viewport shrinks) or a field gets the focus, the field is scrolled up
// just into the visible part, so as much as possible of the sentence and the prompt above it stays in view.

function keepFieldVisible(): void {
  const el = document.activeElement;
  const vv = window.visualViewport;
  if (!vv || !el?.matches("#view input[type=text]")) return;
  const over = el.getBoundingClientRect().bottom - vv.offsetTop - (vv.height - 12);
  if (over > 0) window.scrollBy(0, over);
}

// Installs the two listeners as app.js does; returns their removal.
export function watchViewport(): () => void {
  const vv = window.visualViewport;
  const resized = (): void => void setTimeout(keepFieldVisible, 50);
  const focused = (): void => void setTimeout(keepFieldVisible, 300);
  vv?.addEventListener("resize", resized);
  document.addEventListener("focusin", focused);
  return () => {
    vv?.removeEventListener("resize", resized);
    document.removeEventListener("focusin", focused);
  };
}
