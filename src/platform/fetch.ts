// The browser's fetch as data's Fetch (src/data/ports.ts), passed through as it is: the service worker sees the
// same requests (a set link with `cache: "no-store"`, the built-in files without an init). The signal is the
// browser's own AbortSignal (main.ts makes it), which data knows by its interface only.
import type { Fetch } from "../data/ports.ts";

export const browserFetch: Fetch = (url, init) => fetch(url, init as RequestInit | undefined);
