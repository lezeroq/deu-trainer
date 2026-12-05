// The search's debounce (Decision 12 of the phase-5 plan; app.js's searchTimer): the list follows the search field
// 150 ms after the last key. `flush` sends a value still waiting at once: Words calls it before any other command,
// so a tap right after typing acts on the list of what was typed.

export const SEARCH_MS = 150;

export function debounce<T>(ms: number, fn: (v: T) => void): { call(v: T): void; flush(): void; cancel(): void } {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let waiting: { v: T } | null = null;
  const cancel = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    waiting = null;
  };
  const flush = (): void => {
    const w = waiting;
    cancel();
    if (w) fn(w.v);
  };
  return {
    call(v) {
      cancel();
      waiting = { v };
      timer = setTimeout(flush, ms);
    },
    flush,
    cancel,
  };
}
