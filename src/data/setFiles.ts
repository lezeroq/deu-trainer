// The set files the app fetches: the index of the built-in sets and each built-in file from data/sets/ (written by
// tools/build_app.py), checked as an added set is, and a set link the learner adds or resyncs. A failed link
// comes back as a code; the Sets screen's text for it is app.js's.
import { checkSet, MAX_BYTES } from "../domain/sets.ts";
import type { SetFile, Title } from "../domain/types.ts";
import type { Fetch } from "./ports.ts";

// An entry of data/sets/index.json as build_app.py writes it; read without a check, as the app's own file.
export interface SetIndexEntry {
  id: string;
  default: boolean;
  title: Title;
  count: number;
  file: string;
}

// A set link's answer: its text, the error the request or its body failed with (offline, a blocked origin, a
// connection that broke off), an HTTP status that is not ok, or a size above the set check's MAX_BYTES that the
// server gave (Content-Length), refused before the download.
export type FetchedSet =
  | { kind: "text"; text: string }
  | { kind: "network"; error: unknown }
  | { kind: "http"; status: number }
  | { kind: "tooBig" };

export interface SetFiles {
  loadIndex(): Promise<SetIndexEntry[]>;
  loadBuiltinSet(id: string, file: string): Promise<SetFile>;
  fetchSet(url: string): Promise<FetchedSet>;
}

export function createSetFiles(fetch: Fetch): SetFiles {
  // A file of the app as JSON; a status that is not ok throws its number as the message.
  async function loadJSON(path: string): Promise<unknown> {
    const res = await fetch(path);
    if (!res.ok) throw new Error(String(res.status));
    return await res.json();
  }

  return {
    loadIndex: async () => (await loadJSON("data/sets/index.json")) as SetIndexEntry[],

    // A built-in set file through the same check as an added set; it must hold the set the index names.
    async loadBuiltinSet(id, file) {
      const res = checkSet(await loadJSON("data/sets/" + file));
      if (!res.set || res.set.id !== id) throw new Error(`built-in set ${id} does not pass the check`);
      return res.set;
    },

    // A set link, never from the browser's or the service worker's cache.
    async fetchSet(url) {
      try {
        const res = await fetch(url, { cache: "no-store" });
        if (!res.ok) return { kind: "http", status: res.status };
        if (Number(res.headers.get("Content-Length")) > MAX_BYTES) return { kind: "tooBig" };
        return { kind: "text", text: await res.text() };
      } catch (error) {
        return { kind: "network", error };
      }
    },
  };
}
