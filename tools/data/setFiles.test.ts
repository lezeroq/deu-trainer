// The set files (src/data/setFiles.ts) over a stand-in fetch: the built-in index and set files from data/sets/
// through the app's check, and a set link fetched past every cache, its failure a code the app turns into text.
// Usage: node --import ./tools/ts-register.mjs --test tools/data/setFiles.test.ts   (or `make test`)
import assert from "node:assert/strict";
import test from "node:test";
import type { Fetch, FetchResponse } from "../../src/data/ports.ts";
import { createSetFiles } from "../../src/data/setFiles.ts";
import { checkSet } from "../../src/domain/sets.ts";
import * as SE from "../../src/domain/sets.ts";
import { sample } from "../test-helpers.ts";

// What the stand-in answers for a URL: a body (status 200, with a Content-Length when `length` is given, a body read
// that fails with `broken`), a status without a body, or an error to reject with.
type Answer = { body: unknown; length?: number; broken?: Error } | { status: number } | { error: Error };

// A fetch that records every call as [url, init] and answers from `table`; a URL not in it is a 404.
function fakeFetch(table: Record<string, Answer>) {
  const calls: [string, Parameters<Fetch>[1]][] = [];
  const fetch: Fetch = (url, init) => {
    calls.push([url, init]);
    const a = table[url] ?? { status: 404 };
    if ("error" in a) return Promise.reject(a.error);
    const status = "status" in a ? a.status : 200;
    const text = "body" in a ? (typeof a.body === "string" ? a.body : JSON.stringify(a.body)) : "Not Found";
    const length = "length" in a ? a.length : undefined;
    const broken = "broken" in a ? a.broken : undefined;
    const res: FetchResponse = {
      ok: status >= 200 && status < 300,
      status,
      headers: { get: (name) => (name.toLowerCase() === "content-length" && length !== undefined ? String(length) : null) },
      text: () => (broken ? Promise.reject(broken) : Promise.resolve(text)),
      json: () => Promise.resolve(JSON.parse(text) as unknown),
    };
    return Promise.resolve(res);
  };
  return { fetch, calls };
}

test("built-in sets: the index and each file from data/sets/, through the app's check", async () => {
  const index = [{ id: "kurs-herbst", default: true, title: "Kurs", count: 3, file: "k.json" }];
  const { fetch, calls } = fakeFetch({ "data/sets/index.json": { body: index }, "data/sets/k.json": { body: sample() } });
  const files = createSetFiles(fetch);
  assert.deepEqual(await files.loadIndex(), index);
  assert.deepEqual(calls, [["data/sets/index.json", undefined]]);
  calls.length = 0;
  assert.deepEqual(await files.loadBuiltinSet("kurs-herbst", "k.json"), checkSet(sample()).set);
  assert.deepEqual(calls, [["data/sets/k.json", undefined]]);
});

test("a built-in file that fails the check, holds another set or is missing is an error", async () => {
  const { fetch } = fakeFetch({
    "data/sets/broken.json": { body: { ...sample(), words: "none" } },
    "data/sets/other.json": { body: { ...sample(), id: "kurs-winter" } },
    "data/sets/gone.json": { status: 404 },
  });
  const files = createSetFiles(fetch);
  const notChecked = { message: "built-in set kurs-herbst does not pass the check" };
  await assert.rejects(files.loadBuiltinSet("kurs-herbst", "broken.json"), notChecked);
  await assert.rejects(files.loadBuiltinSet("kurs-herbst", "other.json"), notChecked);
  await assert.rejects(files.loadBuiltinSet("kurs-herbst", "gone.json"), { message: "404" });
  await assert.rejects(files.loadIndex(), { message: "404" }, "no index: data/sets/index.json is not in the table");
});

test("a set link is fetched past every cache; a failure is a code", async () => {
  const url = "https://example.org/set.json";
  const offline = new TypeError("Failed to fetch");
  const text = JSON.stringify(sample());
  const links = (a: Answer) => fakeFetch({ [url]: a });

  let f = links({ error: offline });
  const net = await createSetFiles(f.fetch).fetchSet(url);
  assert.deepEqual(f.calls, [[url, { cache: "no-store" }]]);
  assert.deepEqual(net, { kind: "network", error: offline });
  assert.equal(net.kind === "network" && net.error, offline, "the error as thrown");

  f = links({ status: 404 });
  assert.deepEqual(await createSetFiles(f.fetch).fetchSet(url), { kind: "http", status: 404 });
  assert.deepEqual(f.calls, [[url, { cache: "no-store" }]]);

  f = links({ body: text });
  assert.deepEqual(await createSetFiles(f.fetch).fetchSet(url), { kind: "text", text });
  assert.deepEqual(f.calls, [[url, { cache: "no-store" }]]);
});

test("a set link above 5 MB by its Content-Length is refused before the download; a body that breaks off is a network failure", async () => {
  const url = "https://example.org/set.json";
  const text = JSON.stringify(sample());
  let read = 0;
  const big = fakeFetch({ [url]: { body: text, length: SE.MAX_BYTES + 1 } });
  const counting: typeof big.fetch = async (u, init) => {
    const res = await big.fetch(u, init);
    return { ...res, text: () => (read++, res.text()) };
  };
  assert.deepEqual(await createSetFiles(counting).fetchSet(url), { kind: "tooBig" });
  assert.equal(read, 0, "the body is not read");
  const fits = fakeFetch({ [url]: { body: text, length: SE.MAX_BYTES } });
  assert.deepEqual(await createSetFiles(fits.fetch).fetchSet(url), { kind: "text", text });
  const reset = new TypeError("network error");
  const broken = fakeFetch({ [url]: { body: text, broken: reset } });
  assert.deepEqual(await createSetFiles(broken.fetch).fetchSet(url), { kind: "network", error: reset });
});
