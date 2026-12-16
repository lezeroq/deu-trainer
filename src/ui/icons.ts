// The icons as data: the shapes of each 24×24 line icon, drawn by parts/Icon.svelte.
export type IconName =
  | "learn"
  | "words"
  | "stats"
  | "settings"
  | "close"
  | "left"
  | "right"
  | "check"
  | "again"
  | "reload"
  | "cross"
  | "speaker"
  | "shuffle"
  | "bulb"
  | "moon"
  | "drill"
  | "speak";

export type IconShape = { path: string } | { circle: readonly [cx: number, cy: number, r: number] };

export const ICONS: Record<IconName, readonly IconShape[]> = {
  learn: [
    { path: "M4 5.5h6.5a2 2 0 0 1 2 2V19a1.6 1.6 0 0 0-1.6-1.6H4z" },
    { path: "M20 5.5h-6.5a2 2 0 0 0-1 .3" },
    { path: "M20 5.5v11.9h-6.9a1.6 1.6 0 0 0-1.6 1.6" },
  ],
  words: [
    { path: "M9 6.5h11M9 12h11M9 17.5h11" },
    { circle: [4.5, 6.5, 1.2] },
    { circle: [4.5, 12, 1.2] },
    { circle: [4.5, 17.5, 1.2] },
  ],
  stats: [{ path: "M4 20V10M10 20V4M16 20v-7M21 20H3" }],
  settings: [{ path: "M4 7h9M17 7h3M4 17h3M11 17h9" }, { circle: [15, 7, 2] }, { circle: [9, 17, 2] }],
  close: [{ path: "M6 6l12 12M18 6 6 18" }],
  left: [{ path: "m15 5-7 7 7 7" }],
  right: [{ path: "m9 5 7 7-7 7" }],
  check: [{ path: "m5 12.5 4.5 4.5L19 7.5" }],
  again: [{ path: "M4.5 12a7.5 7.5 0 1 0 2.2-5.3L4.5 9" }, { path: "M4.5 4.5V9H9" }],
  // "again" mirrored: the round arrow clockwise (Settings → About: check for an update)
  reload: [{ path: "M19.5 12a7.5 7.5 0 1 1-2.2-5.3L19.5 9" }, { path: "M19.5 4.5V9H15" }],
  cross: [{ path: "M7 7l10 10M17 7 7 17" }],
  speaker: [{ path: "M4 9.5h3.5L12 5.5v13l-4.5-4H4z" }, { path: "M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" }],
  shuffle: [
    {
      path: "M3 7h3.5c4.5 0 6.5 10 11 10H21M3 17h3.5c1.7 0 3-1.4 4.1-3.2M14 10.2C15 8.4 16.3 7 18 7h3M18.5 4.5 21 7l-2.5 2.5M18.5 14.5 21 17l-2.5 2.5",
    },
  ],
  bulb: [
    { path: "M9.5 18h5M10.5 21h3" },
    { path: "M12 3a6 6 0 0 0-3.7 10.7c.7.6 1.2 1.4 1.2 2.3h5c0-.9.5-1.7 1.2-2.3A6 6 0 0 0 12 3Z" },
  ],
  moon: [{ path: "M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" }],
  drill: [{ circle: [12, 12, 8.5] }, { circle: [12, 12, 4.5] }, { circle: [12, 12, 0.8] }],
  // a speech bubble (the Speak tab)
  speak: [
    { path: "M5.5 4.5h13a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H11l-4.5 3.5v-3.5h-1a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2Z" },
    { path: "M8 9.5h8M8 12.5h5" },
  ],
};
