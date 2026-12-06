// The swipe of the word list's rows (Decision 11 of the phase-5 plan; app.js's swipe listeners, swipeTo, snapShut,
// closeSwipe and swipeAct): a Svelte action on ul.wrows that follows the pointer and draws the row's offset and its
// buttons from swipe.ts. The buttons are Words' markup, drawn for the rows `buttons()` names; a tap on one, or a
// full swipe, calls `act`. A row is known by its .wrow's data-id; rows have touch-action: pan-y, so the browser
// keeps scrolling the list.
import { flushSync } from "svelte";
import type { ActionReturn } from "svelte/action";
import { SWIPE_ANIM, SWIPE_QUIET, buttonState, swipeEnd, swipeOffset, swipeStart } from "./swipe.ts";

export interface SwipeParams {
  canReset(id: string): boolean; // the word has progress: it moves to the right ("Learn again")
  buttons(id: string, reset: boolean | null): void; // draw the row's buttons ("Learn again" with `reset`); null: none
  act(id: string, side: "know" | "reset"): void;
  typed: number; // the searches typed that reached the list: each draws the rows anew, closed
}

// The pointer followed: the row, where it went down, the open row's offset it started from, the row's offset now,
// whether it swipes (`on`), the row's width and whether it moves to the right.
interface Pointer {
  id: number;
  li: HTMLElement;
  x: number;
  y: number;
  base: number;
  dx: number;
  on: boolean;
  w: number;
  reset: boolean;
}

export function swipeRows(node: HTMLElement, params: SwipeParams): ActionReturn<SwipeParams> {
  let p = params;
  let ptr: Pointer | null = null;
  let open: { li: HTMLElement; dx: number; y: number } | null = null; // a row left open
  let quietUntil = 0; // a click on a row until then ends a swipe, not a tap (it does not open the word)
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const later = (fn: () => void, ms: number): void => {
    const timer = setTimeout(() => {
      timers.delete(timer);
      fn();
    }, ms);
    timers.add(timer);
  };
  // The action of a full swipe, waiting for the row to slide out: it is done at once when anything else happens
  // first (a tap, a click, the address bar, the list going), as app.js's timer acts whatever the screen. Not before
  // the toast's undo: app.js's timer acted after it, so the undo takes back the toast's own word, not the swipe's.
  let pending: { timer: ReturnType<typeof setTimeout>; done: () => void } | null = null;
  const onToast = (t: EventTarget | null): boolean => t instanceof Element && !!t.closest("#toast");
  const flushAct = (): void => {
    const q = pending;
    pending = null;
    if (!q) return;
    clearTimeout(q.timer);
    q.done();
  };
  // the rows whose buttons are drawn: none is left drawn when the list goes (a word's card, another screen)
  const drawn = new Set<string>();
  const buttons = (id: string, reset: boolean | null): void => {
    if (reset === null) drawn.delete(id);
    else drawn.add(id);
    p.buttons(id, reset);
  };

  const rowOf = (li: HTMLElement): HTMLElement => li.querySelector<HTMLElement>(".wrow")!;
  const idOf = (li: HTMLElement): string => rowOf(li).dataset.id!;
  // a row of this list under the pointer, and its li
  const rowAt = (t: EventTarget | null): HTMLElement | null => {
    const row = t instanceof Element ? t.closest<HTMLElement>(".wrow") : null;
    return row && node.contains(row) ? row : null;
  };
  const reduceMotion = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches;

  // the row's buttons, drawn before they are styled
  function showButtons(li: HTMLElement, reset: boolean): void {
    if (li.querySelector(".wact")) return;
    buttons(idOf(li), reset);
    flushSync();
  }

  // Puts a row at offset dx: negative shows "Уже знаю", positive "Учить заново"; `snap` animates it.
  function swipeTo(li: HTMLElement, dx: number, snap: boolean): void {
    const w = li.offsetWidth;
    li.classList.toggle("snap", snap);
    li.classList.toggle("swiped", dx !== 0);
    rowOf(li).style.transform = dx ? `translateX(${dx}px)` : "";
    for (const [b, d] of [
      [li.querySelector<HTMLElement>(".wact.know"), -dx],
      [li.querySelector<HTMLElement>(".wact.reset"), dx],
    ] as const) {
      if (!b) continue;
      const s = buttonState(d, w);
      b.style.width = `${s.width}px`;
      b.style.setProperty("--fade", String(s.fade));
      b.classList.toggle("full", s.full);
      b.tabIndex = s.focusable ? 0 : -1;
    }
  }

  // A row snaps back closed; its buttons go once they are out of view.
  function snapShut(li: HTMLElement): void {
    if (!li.isConnected) return;
    swipeTo(li, 0, true);
    const id = idOf(li);
    later(() => {
      if (open?.li !== li && ptr?.li !== li) buttons(id, null);
    }, SWIPE_ANIM + 50);
  }

  function closeSwipe(): void {
    const o = open;
    open = null;
    if (o) snapShut(o.li);
  }

  // The action of a row's button; a full swipe first slides the row out of view. The row is then closed as the
  // list draws it (app.js draws the list anew), or leaves the list.
  function act(li: HTMLElement, side: "know" | "reset", full: boolean): void {
    if (!li.isConnected) return;
    const id = idOf(li);
    open = null;
    const done = (): void => {
      p.act(id, side);
      li.classList.remove("snap", "swiped");
      rowOf(li).style.transform = "";
      buttons(id, null);
    };
    if (!full || reduceMotion()) return done();
    swipeTo(li, (side === "know" ? -1 : 1) * li.offsetWidth, true);
    flushAct();
    pending = { timer: setTimeout(flushAct, SWIPE_ANIM), done };
  }

  function down(e: PointerEvent): void {
    if (!onToast(e.target)) flushAct();
    if (open && !open.li.isConnected) open = null;
    const row = rowAt(e.target);
    const li = row?.parentElement ?? null;
    const o = open;
    // anything but the open row and its button closes it
    const onButton = e.target instanceof Element && !!e.target.closest(".wact");
    if (o && li !== o.li && !(e.target instanceof Node && o.li.contains(e.target) && onButton)) closeSwipe();
    if (!li || !e.isPrimary || e.button !== 0 || ptr?.on) return;
    ptr = {
      id: e.pointerId,
      li,
      x: e.clientX,
      y: e.clientY,
      base: o?.li === li ? o.dx : 0,
      dx: 0,
      on: false,
      w: 0,
      reset: false,
    };
  }

  function move(e: PointerEvent): void {
    const q = ptr;
    if (!q || e.pointerId !== q.id) return;
    const dx = e.clientX - q.x,
      dy = e.clientY - q.y;
    if (!q.on) {
      const start = swipeStart(dx, dy);
      if (start === "scroll") {
        ptr = null; // a scroll of the list
        return;
      }
      if (start === "wait") return;
      q.on = true;
      q.w = q.li.offsetWidth;
      q.reset = p.canReset(idOf(q.li));
      showButtons(q.li, q.reset);
      try {
        rowOf(q.li).setPointerCapture(e.pointerId);
      } catch {
        /* a pointer the browser does not track (synthetic events) */
      }
    }
    e.preventDefault();
    q.dx = swipeOffset(q.base, dx, q.w, q.reset);
    swipeTo(q.li, q.dx, false);
  }

  function up(e: PointerEvent): void {
    const q = ptr;
    if (!q || e.pointerId !== q.id) return;
    ptr = null;
    const cancel = e.type === "pointercancel";
    if (!q.on) {
      // a tap on the open row closes it and does not open the word
      if (!cancel && open?.li === q.li) {
        closeSwipe();
        quietUntil = performance.now() + SWIPE_QUIET;
      }
      return;
    }
    if (e.pointerType === "mouse") quietUntil = performance.now() + SWIPE_QUIET; // the click that follows the drag
    const end = swipeEnd(q.dx, q.w, cancel);
    if (end.kind === "act") return act(q.li, end.side, true);
    if (end.kind === "open") {
      swipeTo(q.li, end.offset, true);
      open = { li: q.li, dx: end.offset, y: scrollY };
    } else {
      if (open?.li === q.li) open = null;
      snapShut(q.li);
    }
  }

  // The click that ends a swipe, or the tap that closes an open row, does not open the word. Any other click closes
  // an open row at once, as app.js draws the list anew after every command: one that a tap did not start (a key,
  // Enter on a tab); a tap has already closed it on pointerdown.
  function clicked(e: MouseEvent): void {
    if (!onToast(e.target)) flushAct();
    if (performance.now() <= quietUntil && rowAt(e.target)) {
      quietUntil = 0;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const o = open;
    if (!o || (e.target instanceof Element && o.li.contains(e.target) && e.target.closest(".wact"))) return;
    open = null;
    swipeTo(o.li, 0, false);
    buttons(idOf(o.li), null);
  }

  // A tap on a row's button does its action.
  function tapButton(e: MouseEvent): void {
    const b = e.target instanceof Element ? e.target.closest<HTMLElement>(".wact") : null;
    const li = b?.parentElement;
    if (!b || !li || !node.contains(b)) return;
    act(li, b.classList.contains("know") ? "know" : "reset", false);
  }

  // The list drawn anew without a tap, by a search typed (app.js's renderWordList: no pointer followed, no row
  // open): the open row, and a row being swiped, are closed at once, without their buttons.
  function redrawn(): void {
    for (const li of [open?.li, ptr?.on ? ptr.li : null]) {
      if (!li) continue;
      li.classList.remove("snap", "swiped");
      rowOf(li).style.transform = "";
      buttons(idOf(li), null);
    }
    open = ptr = null;
  }

  // A scroll of the list closes an open row.
  function scrolled(): void {
    if (open && !ptr?.on && Math.abs(scrollY - open.y) > 4) closeSwipe();
  }

  document.addEventListener("pointerdown", down);
  document.addEventListener("pointermove", move);
  document.addEventListener("pointerup", up);
  document.addEventListener("pointercancel", up);
  document.addEventListener("click", clicked, true);
  node.addEventListener("click", tapButton);
  addEventListener("scroll", scrolled, { passive: true });
  addEventListener("popstate", flushAct); // before the hashchange that App routes on
  return {
    update(next) {
      const draw = next.typed !== p.typed;
      p = next;
      if (draw) redrawn();
    },
    destroy() {
      flushAct();
      for (const timer of timers) clearTimeout(timer);
      for (const id of [...drawn]) buttons(id, null);
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", up);
      document.removeEventListener("click", clicked, true);
      node.removeEventListener("click", tapButton);
      removeEventListener("scroll", scrolled);
      removeEventListener("popstate", flushAct);
    },
  };
}
