// The Sets screen (DESIGN 10.6) as a view, and its commands: the set and group switches, adding a set from a file or a
// link (the preset links too), resync, delete and the questions. Every message is a code with its values (codes.ts);
// the browser's error text stays as it is (a diagnostic). The stamps of a stored set use real time, not the
// ?debug-shiftable clock. Nothing changes unless a file passes the check and is stored.
import * as SE from "../domain/sets.ts";
import type { Problem } from "../domain/sets.ts";
import type { AddedSet, SetFile, SetSource, Title } from "../domain/types.ts";
import type { AddedEntry, BuiltinEntry, Counts, SetEntry } from "./catalog.ts";
import { errText } from "./codes.ts";
import type { SetsMessage } from "./codes.ts";
import type { Ctx } from "./context.ts";
import * as M from "./marks.ts";
import type { Readable } from "./observable.ts";
import type { PickedFile } from "./ports.ts";

// Where a set comes from: built in, a link (its host, or its last two parts on the app's own site, linkLabel), or a
// file (its name, "?" without one).
export type Source = { kind: "builtin" } | { kind: "link"; host: string } | { kind: "file"; name: string };

// A set on the screen (setBlock). `on` its switch, `disabled` the switch is off-limits (a file with problems);
// `line` what its head says: the words by state of every word of the set with its source, the source of a file with
// problems, or the size of a built-in set that is still loading; `groups` by order, then position, each with its
// words by state and its switch (disabled while the set is off); `problems` those of an added set's file;
// `actions` a built-in set's file address, or an added set's buttons: Resync (a link or a preset set; else Update
// from a file), disabled while `busy`, Delete, disabled while this set's Resync runs (`syncing`), and whether its
// delete question is open.
export interface SetBlock {
  id: string;
  title: Title;
  builtin: boolean;
  on: boolean;
  disabled: boolean;
  line:
    | { kind: "loaded"; counts: Counts; source: Source }
    | { kind: "problems"; source: Source }
    | { kind: "waiting"; count: number };
  groups: { key: string; id: string; title: Title; order: number; counts: Counts; on: boolean; disabled: boolean }[];
  problems: Problem[] | null;
  actions:
    | { kind: "builtin"; url: string }
    | { kind: "added"; resync: boolean; busy: boolean; syncing: boolean; confirmDelete: boolean };
}

// `presets` the preset sets not on the device, with their link and whether Add can be pressed; `db` IndexedDB is
// there (adding is off without it); `busy` a link is being fetched; `link` the address typed; `msg` the message
// after an add, an update or a delete; `replace` the id of the set the replace question is about.
export interface SetsView {
  blocks: SetBlock[];
  presets: { id: string; url: string; can: boolean }[];
  db: boolean;
  busy: boolean;
  link: string;
  msg: SetsMessage | null;
  replace: string | null;
}

// `typeLink` is the link field's text as typed; `addLink` its submit with the text in it; `readFile` a file chosen
// to add a set (`expect` null) or to update set `expect`; `delete` answers the delete question (`keep` the
// progress), `replace` and `cancel` the open question.
export interface SetsScreen {
  state: Readable<SetsView>;
  switchSet(id: string, on: boolean): Promise<void>;
  switchGroup(key: string, on: boolean): void;
  typeLink(text: string): void;
  addLink(typed: string): Promise<void>;
  readFile(file: PickedFile, expect: string | null): Promise<void>;
  resync(id: string): Promise<void>;
  addPreset(id: string): Promise<void>;
  askDelete(id: string): void;
  delete(keep: boolean): Promise<void>;
  replace(): Promise<void>;
  cancel(): void;
}

// The problems of an entry's file: an added set's (null when it loaded); a built-in entry has none (undefined).
const problemsOf = (e: SetEntry): Problem[] | null | undefined => (e as Partial<AddedEntry>).problems;
// A set file above the set check's MAX_BYTES (a file's size, a link's Content-Length).
const TOO_BIG: SetsMessage = {
  ok: false,
  code: "sets.bad",
  problems: [{ code: "tooBig", mb: SE.MAX_BYTES / 1024 / 1024 }],
  errors: [],
};
// The source of an added set's record as stored, if it has one.
const sourceOfRecord = (e: AddedEntry): SetSource | undefined => e.rec?.source;

export function createSets(c: Ctx): SetsScreen {
  const { S, state, catalog, hub, deps } = c;
  const ui = state.sets;
  const origin = new URL(deps.page.href).origin;
  const db = (): boolean => deps.addedSets.dbAvailable();
  // The screen's buttons and switches are there (commands are total).
  const shown = (): boolean => !state.run && state.tab === "sets";

  function sourceOf(entry: SetEntry): Source {
    if (entry.builtin) return { kind: "builtin" };
    const src = sourceOfRecord(entry);
    if (src?.kind === "url") return { kind: "link", host: SE.linkLabel(src.url, origin) };
    return { kind: "file", name: (src as { name?: string } | undefined)?.name || "?" };
  }
  // A preset set is resynced from its preset link, whatever its source was (SE.PRESET_SETS).
  const canResync = (entry: AddedEntry): boolean => sourceOfRecord(entry)?.kind === "url" || !!SE.presetUrl(entry.id);
  // The address a built-in set is loaded from: its file in the build, next to the app.
  const builtinUrl = (entry: BuiltinEntry): string => new URL(`data/sets/${entry.file}`, deps.page.href).href;

  function block(entry: SetEntry): SetBlock {
    const on = catalog.setOn(entry);
    const problems = problemsOf(entry);
    const conf = ui.confirm;
    const set = entry.set;
    return {
      id: entry.id,
      title: entry.title,
      builtin: entry.builtin,
      on,
      disabled: !!problems,
      line: set
        ? {
            kind: "loaded",
            counts: catalog.countWords(catalog.words.filter((w) => w.set === entry.id)),
            source: sourceOf(entry),
          }
        : problems
          ? { kind: "problems", source: sourceOf(entry) }
          : { kind: "waiting", count: (entry as BuiltinEntry).count || 0 },
      groups: set
        ? set.groups
            .map((g, i): [SetFile["groups"][number], number] => [g, i])
            .sort((a, b) => a[0].order - b[0].order || a[1] - b[1])
            .map(([g]) => ({
              key: SE.uidOf(entry.id, g.id),
              id: g.id,
              title: g.title,
              order: g.order,
              counts: catalog.countWords(catalog.words.filter((w) => w.set === entry.id && w.group === g.id)),
              on: catalog.groupOn(entry.id, g.id),
              disabled: !on,
            }))
        : [],
      problems: problems ?? null,
      actions: entry.builtin
        ? { kind: "builtin", url: builtinUrl(entry) }
        : {
            kind: "added",
            resync: canResync(entry),
            busy: ui.busy,
            syncing: ui.syncing === entry.id,
            confirmDelete: conf?.kind === "delete" && conf.id === entry.id,
          },
    };
  }

  const view = hub.view((): SetsView => {
    const can = db() && !ui.busy;
    // none when the added sets could not be read at the start: the preset may be there already (DESIGN 21)
    const presets = ui.unread ? [] : SE.PRESET_SETS.filter((p) => !catalog.setById(p.id));
    return {
      blocks: catalog.sets.map(block),
      presets: presets.map((p) => ({ id: p.id, url: p.url, can })),
      db: db(),
      busy: ui.busy,
      link: ui.link,
      msg: ui.msg,
      replace: ui.confirm?.kind === "replace" ? ui.confirm.set.id : null,
    };
  });

  // The screen's message, and any question closed.
  function message(m: SetsMessage): void {
    ui.msg = m;
    ui.confirm = null;
  }

  // A set file arrived from a file or a link. `expect`: the id of the set being updated (null: adding).
  async function receiveSet(text: string, source: SetSource, expect: string | null): Promise<void> {
    const res = SE.parseSet(text);
    if (!res.set) return message({ ok: false, code: "sets.bad", problems: res.problems, errors: [] });
    const id = res.set.id;
    if (expect && id !== expect) return message({ ok: false, code: "sets.otherId", id, want: expect });
    const old = catalog.setById(id);
    if (old?.builtin) return message({ ok: false, code: "sets.builtinId", id });
    if (!db()) return message({ ok: false, code: "sets.noDb" });
    if (old && !expect) {
      ui.msg = null;
      ui.confirm = { kind: "replace", set: res.set, file: res.file, source };
      return;
    }
    await storeSet(res.set, res.file, source);
  }

  async function storeSet(set: SetFile, file: unknown, source: SetSource): Promise<void> {
    // receiveSet refuses a built-in set's id: a set of the same id is an added one
    const old = catalog.addedById(set.id);
    const now = deps.realClock.now();
    const rec: AddedSet = { id: set.id, file, source, added: old?.rec.added ?? now, updated: now };
    try {
      await deps.addedSets.putAddedSet(rec);
    } catch (e) {
      return message({ ok: false, code: "sets.saveFail", why: errText(e) });
    }
    const diff = SE.diffSets(old?.set ?? null, set);
    catalog.putAdded(rec, set);
    afterChange();
    const named = { id: set.id, title: set.title };
    if (!old) message({ ok: true, code: "sets.added", set: named, words: set.words.length, groups: set.groups.length });
    else if (diff.same) message({ ok: true, code: "sets.same", set: named });
    else message({ ok: true, code: "sets.updated", set: named, changes: diff });
  }

  // Adds (expect = null) or resyncs (expect = the set id) a set from a link; never from the browser's or the
  // service worker's cache (setFiles.fetchSet).
  async function fetchSet(url: string, expect: string | null): Promise<void> {
    ui.busy = true;
    ui.syncing = expect;
    ui.msg = null;
    hub.changed();
    try {
      const got = await deps.setFiles.fetchSet(url);
      if (got.kind === "network") return message({ ok: false, code: "sets.fetchFail", url, why: errText(got.error) });
      if (got.kind === "http") return message({ ok: false, code: "sets.fetchFail", url, why: `HTTP ${got.status}` });
      if (got.kind === "tooBig") return message(TOO_BIG);
      await receiveSet(got.text, { kind: "url", url }, expect);
    } finally {
      ui.busy = false;
      ui.syncing = null;
      hub.changed();
    }
  }

  // A set stored or deleted (DESIGN 21): the undo on offer would put back a state from before it, so it goes; a run
  // the learner opened while the set was being written (a Resync's download takes a while) ends when its word is no
  // word of the sets any more. A drill keeps those of its items its topic still has, and ends without the item shown.
  function afterChange(): void {
    M.dropUndo(c);
    const ex = state.run?.ex;
    const d = state.run?.drill;
    if (d) {
      const keys = new Set(d.items.map((it) => it.key));
      d.items = d.topic.items(catalog.enabledWords, S.learn.progress).filter((it) => keys.has(it.key));
    }
    if (ex && !(d ? d.items.some((it) => it.key === d.item?.key) : catalog.word(ex.id))) {
      state.run = null;
      c.wake();
    }
  }

  // Deletes an added set; its progress too unless `keep`.
  async function deleteSet(id: string, keep: boolean): Promise<void> {
    try {
      await deps.addedSets.deleteAddedSet(id);
    } catch (e) {
      return message({ ok: false, code: "sets.saveFail", why: errText(e) });
    }
    catalog.remove(id);
    afterChange();
    const sets = { ...S.settings.sets };
    delete sets[id];
    S.settings.sets = sets;
    if (S.settings.groupsOff) {
      const off = Object.fromEntries(Object.entries(S.settings.groupsOff).filter(([k]) => !k.startsWith(id + ":")));
      if (Object.keys(off).length) S.settings.groupsOff = off;
      else delete S.settings.groupsOff;
    }
    c.save("settings");
    if (!keep) {
      const ofSet = (k: string): boolean => k.startsWith(id + ":");
      for (const k of Object.keys(S.learn.progress)) if (ofSet(k)) delete S.learn.progress[k];
      if (S.learn.last && ofSet(S.learn.last)) S.learn.last = null;
      // the set's drill records too (DESIGN 21): an item's key starts with its word's progress key
      for (const recs of Object.values(S.drills)) for (const k of Object.keys(recs)) if (ofSet(k)) delete recs[k];
      c.save("learn", "drills");
    }
    message({ ok: true, code: "sets.deleted" });
  }

  return {
    state: view,
    async switchSet(id, on) {
      const entry = catalog.setById(id);
      // a set's switch, disabled with problems (commands are total)
      if (!shown() || !entry || problemsOf(entry)) return;
      await catalog.switchSet(id, on);
      hub.changed();
    },
    switchGroup(key, on) {
      // a group's switch, disabled while its set is off (commands are total)
      const owner = catalog.sets.find(
        (e) => e.set && catalog.setOn(e) && e.set.groups.some((g) => SE.uidOf(e.id, g.id) === key),
      );
      if (!shown() || !owner) return;
      catalog.switchGroup(key, on);
      hub.changed();
    },
    typeLink(text) {
      if (!shown() || !db()) return; // the field is disabled without IndexedDB (commands are total)
      ui.link = text;
      hub.changed();
    },
    // The set-link form's submit: the text stays in the field until a set is added or updated from it.
    async addLink(typed) {
      // Add is disabled without IndexedDB and while busy (commands are total)
      if (!shown() || !db() || ui.busy) return;
      ui.link = typed;
      const url = SE.resolveSetUrl(typed, deps.page.baseURI);
      if (!url) {
        message({ ok: false, code: "sets.badLink" });
        return hub.changed();
      }
      await fetchSet(url, null);
      if (ui.msg?.ok) ui.link = "";
      hub.changed();
    },
    // The file input's change (no button to check: the file arrives after the picker closes).
    async readFile(file, expect) {
      ui.msg = null;
      try {
        if (file.size > SE.MAX_BYTES) return message(TOO_BIG);
        await receiveSet(await file.text(), { kind: "file", name: file.name }, expect);
      } catch (e) {
        message({ ok: false, code: "sets.bad", problems: [], errors: [errText(e)] });
      } finally {
        hub.changed();
      }
    },
    async resync(id) {
      const entry = catalog.setById(id);
      // the Resync button: an added set from a link or a preset one, disabled while busy (commands are total)
      if (!shown() || ui.busy || !entry || entry.builtin || !canResync(entry)) return;
      const url = SE.presetUrl(id) ?? (sourceOfRecord(entry) as { url?: string } | undefined)?.url;
      if (url) await fetchSet(url, id);
    },
    async addPreset(id) {
      // a preset not on the device; Add is disabled without IndexedDB and while busy (commands are total)
      if (!shown() || !db() || ui.busy || catalog.setById(id)) return;
      const url = SE.presetUrl(id);
      if (url) await fetchSet(url, id);
    },
    askDelete(id) {
      const entry = catalog.setById(id);
      // an added set's Delete (commands are total), disabled while its Resync runs (DESIGN 21)
      if (!shown() || !entry || entry.builtin || ui.syncing === id) return;
      const same = ui.confirm?.kind === "delete" && ui.confirm.id === id;
      ui.confirm = same ? null : { kind: "delete", id };
      ui.msg = null;
      hub.changed();
    },
    // The questions' buttons are on the Sets screen: a replace question that arrives after the learner left it
    // cannot be answered (commands are total).
    async delete(keep) {
      const conf = ui.confirm;
      if (!shown() || conf?.kind !== "delete" || ui.syncing === conf.id) return; // not while its Resync runs
      await deleteSet(conf.id, keep);
      hub.changed();
    },
    async replace() {
      const conf = ui.confirm;
      if (!shown() || conf?.kind !== "replace") return;
      ui.confirm = null;
      await storeSet(conf.set, conf.file, conf.source);
      hub.changed();
    },
    cancel() {
      if (!shown() || !ui.confirm) return; // the button is in a question (commands are total)
      ui.confirm = null;
      hub.changed();
    },
  };
}
