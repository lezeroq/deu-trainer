// State as stores over one change signal (docs/design/ARCHITECTURE.md, "How state reaches the screens"): every
// command ends with `changed()`, as app.js's actions end with render(), and each view computes its value again for
// whoever subscribed. A view is a Svelte store without depending on Svelte.

// Svelte's store contract: `run` is called at once and after each change; the result unsubscribes.
export interface Readable<T> {
  subscribe(run: (value: T) => void): () => void;
}

// The change signal: `view(compute)` is a store whose value is `compute()`; `changed()` tells every view that is
// subscribed to compute again.
export interface Hub {
  view<T>(compute: () => T): Readable<T>;
  changed(): void;
}

// `before` runs at every `changed()`, before any view computes (the due words wake there, as app.js's views wake
// them while drawing). A view calls `compute` only while it has subscribers: once for each new subscriber and
// once per `changed()`. A `changed()` from inside a round (a subscriber that runs a command) only marks the round
// to run again, so every subscriber ends on the latest value, in order.
export function createHub(before: () => void): Hub {
  const views = new Set<() => void>(); // the notify of each view that has subscribers
  let running = false; // a round is notifying
  let pending = false; // a changed() came during the round

  function view<T>(compute: () => T): Readable<T> {
    const runs = new Set<{ run: (value: T) => void }>(); // one entry per subscription, the same `run` twice too
    const notify = (): void => {
      const value = compute();
      for (const sub of [...runs]) if (runs.has(sub)) sub.run(value);
    };
    return {
      subscribe(run) {
        const value = compute(); // before registering: a compute that throws leaves no subscription
        const sub = { run };
        runs.add(sub);
        views.add(notify);
        run(value);
        return () => {
          runs.delete(sub);
          if (!runs.size) views.delete(notify);
        };
      },
    };
  }

  function changed(): void {
    if (running) {
      pending = true;
      return;
    }
    running = true;
    try {
      do {
        pending = false;
        before();
        for (const notify of [...views]) if (views.has(notify)) notify();
      } while (pending);
    } finally {
      running = false;
      pending = false;
    }
  }

  return { view, changed };
}
