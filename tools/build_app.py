"""Build the app into dist/.

Usage: python3 tools/build_app.py [out-dir]   (default dist/; the out-dir is the app's root, removed and written anew)

Runs Vite (vite.config.ts), which builds the app's one page, index.html (src/), with its scripts in js/ and its
styles in assets/, and copies public/ (manifest.webmanifest, icons/: the page links them without Vite, so their
URLs never change) to the same paths, without dotfiles; copies docs/SET_FORMAT.md (as set-format.txt), then writes
  data/sets/<id>.json   every built-in word set in the set file format (docs/SET_FORMAT.md, DESIGN 10.1):
                        words in rank order with gloss, forms, present tense of verbs, examples and their
                        translations inside
  data/sets/index.json  [{ id, title, file, default, count }] in list order
  js/version.js, sw.js  version hash over all files, service worker precaching all of them (js/version.js is
                        imported by the bundle at run time, so it is outside the bundle and the hash)
and copies the owner's own sets, sets/*.json, unchanged to <out>/sets/ (not precached, not in the version).
Every set file written or copied is run through the app's own check (tools/check_sets.mjs, with node and the
.ts hook, as the Makefile runs it); a file that fails it is reported with a warning, but a check that cannot run
or crashes fails the build.

data/words.json is the word list (read-only source data; `set` says which built-in set a word belongs to).
The content files (data/glosses.json, data/forms.json, data/adjectives.json, data/conj.json,
data/examples/*.json, data/translations/*.json) may be missing, partial or even half-written while content
is being produced: whatever cannot be read is skipped with a warning, and the word ships without it (a word
without a gloss shows its German word instead).
"""

import hashlib
import json
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any, NoReturn

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
DIST = ROOT / "dist"  # the app itself, served at a site's root (main() takes another one from the command line)
OWN_SETS = ROOT / "sets"  # the owner's own set files, served next to the app at sets/
SW_TEMPLATE = ROOT / "tools" / "sw.template.js"  # sw.js before build_sw() fills in the version and the list
VITE_CONFIG = ROOT / "vite.config.ts"  # builds the page; its paths are relative to ROOT (Vite runs there)

# The built-in word sets. A word belongs to the set named by its `set` field in data/words.json. `order` is the
# order number of the set's single group (DESIGN 10.5): the owner's own sets with smaller numbers come first.
# A later set (A2, ...) is one more entry here plus its words; the app needs no change. Set ids never change:
# progress is stored under <set id>:<word id>.
SETS: list[dict[str, Any]] = [
    {
        "id": "a1-core",
        "title": {"ru": "A1", "en": "A1"},
        "default": True,
        "order": 1000,
    },
    {
        "id": "a1-extra",
        "title": {"ru": "A1+", "en": "A1+"},
        "default": False,
        "order": 2000,
    },
]
ADJ_ENDINGS = ["e", "er", "es", "en", "em"]
SLOTS = ("ich", "du", "er", "wir", "ihr")
CARD_ONLY = "shown on the card only, never asked"  # the text of check_sets.mjs's warning
CHECK_SETS = ROOT / "tools" / "check_sets.mjs"
# check_sets.mjs's exit code when it ran through and rejected a file; any other non-zero exit is a crash
CHECK_SETS_REJECTED = 2
# every Node script of tools/ runs through the .ts hook, so it may import src/**/*.ts on any Node 22 (the
# Makefile's NODE); an absolute file URL, since the check runs with no cwd of its own
TS_REGISTER = (ROOT / "tools" / "ts-register.mjs").as_uri()


def load_json(path: Path) -> Any:
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def write_json(path: Path, obj: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))


def load_optional(path: Path, kind: type, what: str) -> Any:
    """A content file, or an empty one if it is missing or cannot be read (yet)."""
    if not path.exists():
        print(f"{what}: {path.relative_to(ROOT)} missing, skipped")
        return kind()
    try:
        obj = load_json(path)
    except (json.JSONDecodeError, UnicodeDecodeError) as e:
        print(f"WARN {path.relative_to(ROOT)} cannot be read ({e}), skipped")
        return kind()
    if not isinstance(obj, kind):
        print(f"WARN {path.relative_to(ROOT)} is not a {kind.__name__}, skipped")
        return kind()
    return obj


def sentence_ok(s: Any) -> bool:
    return isinstance(s, str) and s.count("[[") == s.count("]]") and bool(s.strip())


def load_examples(ids: set[str]) -> dict[str, list[str]]:
    out: dict[str, list[str]] = {}
    bad = 0
    for path in sorted((DATA / "examples").glob("*.json")):
        batch = load_optional(path, dict, "examples")
        for wid, sentences in batch.items():
            if wid not in ids or not isinstance(sentences, list):
                bad += 1
                continue
            have = out.setdefault(wid, [])
            for s in sentences:
                if not sentence_ok(s):
                    bad += 1
                elif s not in have:
                    have.append(s)
    if bad:
        print(f"WARN examples: {bad} entries skipped (unknown id or malformed sentence)")
    return {k: v for k, v in out.items() if v}


def load_translations(ids: set[str]) -> dict[str, dict[str, str]]:
    """data/translations/*.json merged: { id: { sentence as in the examples: ru } }."""
    out: dict[str, dict[str, str]] = {}
    for path in sorted((DATA / "translations").glob("*.json")):
        for wid, pairs in load_optional(path, dict, "translations").items():
            if wid in ids and isinstance(pairs, dict):
                out.setdefault(wid, {}).update(
                    {k: v.strip() for k, v in pairs.items() if isinstance(k, str) and isinstance(v, str) and v.strip()}
                )
    return out


def ship_examples(
    words: list[dict[str, Any]], content: dict[str, list[str]], translations: dict[str, dict[str, str]]
) -> tuple[dict[str, list[str]], dict[str, list[str | None]]]:
    """The sentences shipped per word and their translations, index by index.

    A word gets its content sentences (none if it has none). A translation is looked up by the sentence as the
    content has it (with [[ ]] marks); a sentence without one gets null. Words without any translation are left
    out of the second map.
    """
    examples: dict[str, list[str]] = {}
    examples_ru: dict[str, list[str | None]] = {}
    for w in words:
        wid = w["id"]
        if not content.get(wid):
            continue
        examples[wid] = list(content[wid])
        tr = translations.get(wid, {})
        ru = [tr.get(s) for s in content[wid]]
        if any(ru):
            examples_ru[wid] = ru
    return examples, examples_ru


def set_of(w: dict[str, Any]) -> str:
    sid = w.get("set")
    if any(s["id"] == sid for s in SETS):
        return str(sid)
    raise SystemExit(f"word {w['id']} belongs to no built-in set (set: {sid!r})")


def load_conj(ids: set[str]) -> dict[str, dict[str, str]]:
    """data/conj.json: { id: { ich, du, er, wir, ihr } } (at least two slots, each a non-empty text)."""
    out: dict[str, dict[str, str]] = {}
    bad = 0
    for wid, c in load_optional(DATA / "conj.json", dict, "conj").items():
        ok = (
            wid in ids
            and isinstance(c, dict)
            and len(c) >= 2
            and all(k in SLOTS and isinstance(v, str) and v.strip() for k, v in c.items())
        )
        if ok:
            out[wid] = {k: c[k].strip() for k in SLOTS if k in c}
        else:
            bad += 1
    if bad:
        print(f"WARN conj: {bad} entries skipped (unknown id or malformed)")
    return out


def adjective_form(stem: str, ending: str) -> str:
    """The stem with an ending; a stem's final e is dropped before an ending that starts with e (müde → müder), as
    the app's lookup does (forms.lookupForms)."""
    return stem + (ending[1:] if stem.endswith("e") and ending.startswith("e") else ending)


def word_forms(words: list[dict[str, Any]], forms: dict[str, Any], adjectives: set[str]) -> dict[str, list[str]]:
    """{ id: [form, ...] }: the content forms, plus the adjective endings of adjectives."""
    out: dict[str, list[str]] = {}
    for w in words:
        wid = w["id"]
        base = forms.get(wid)
        lst = [f for f in base if isinstance(f, str) and f.strip()] if isinstance(base, list) else []
        if wid in adjectives:
            stems = lst or [w["answer"]]
            lst = lst + [adjective_form(s, e) for s in stems[:1] for e in ADJ_ENDINGS]
        if lst:
            out[wid] = list(dict.fromkeys(lst))
    return out


def set_word(
    w: dict[str, Any],
    gloss: Any,
    forms: list[str] | None,
    examples: list[str] | None,
    examples_ru: list[str | None] | None,
    conj: dict[str, str] | None = None,
) -> dict[str, Any]:
    """A word of the set file format (docs/SET_FORMAT.md); empty optional fields are left out. A word without
    a gloss shows its German word."""
    out: dict[str, Any] = {
        "id": w["id"],
        "w": w["answer"],
        "ru": gloss.strip() if isinstance(gloss, str) and gloss.strip() else w["answer"],
        "pos": w["pos"],
    }
    if w.get("articles"):
        out["a"] = w["articles"]
    if w.get("plural"):
        out["pl"] = w["plural"]
    if w.get("feminine"):
        out["fem"] = w["feminine"]
    if forms:
        out["forms"] = forms
    if conj:
        out["conj"] = conj
    if examples:
        ru = examples_ru or []
        out["ex"] = [[s, ru[i]] if i < len(ru) and ru[i] else [s] for i, s in enumerate(examples)]
    out["f"] = round(w["freq"], 3)
    return out


def build_sets(words: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The built-in sets in the set file format, words in rank order. Returns them in the order of SETS."""
    ids = {w["id"] for w in words}
    glosses = load_optional(DATA / "glosses.json", dict, "glosses")
    forms = word_forms(
        words,
        load_optional(DATA / "forms.json", dict, "forms"),
        set(load_optional(DATA / "adjectives.json", list, "adjectives")),
    )
    conj = load_conj(ids)
    content = load_examples(ids)
    translations = load_translations(ids)
    examples, examples_ru = ship_examples(words, content, translations)

    n_gloss = sum(1 for w in words if isinstance(glosses.get(w["id"]), str) and glosses[w["id"]].strip())
    if n_gloss < len(words):
        print(f"WARN glosses: {len(words) - n_gloss} words without a gloss show their German word")
    print(f"words: {len(words)}, {n_gloss} glosses, {len(forms)} with forms, {len(conj)} verbs with conj")
    print(f"examples: {len(examples)} words with sentences, {len(words) - len(examples)} without any")
    n_sent = sum(len(v) for v in examples.values())
    n_ru = sum(1 for v in examples_ru.values() for r in v if r)
    print(f"translations: {n_ru} of {n_sent} shipped sentences, {len(examples_ru)} words")

    out = []
    for s in SETS:
        members = [w for w in words if set_of(w) == s["id"]]
        out.append(
            {
                "format": 1,
                "id": s["id"],
                "title": s["title"],
                "groups": [{"id": "main", "title": s["title"], "order": s["order"]}],
                "words": [
                    set_word(
                        w,
                        glosses.get(w["id"]),
                        forms.get(w["id"]),
                        examples.get(w["id"]),
                        examples_ru.get(w["id"]),
                        conj.get(w["id"]),
                    )
                    for w in members
                ],
            }
        )
    return out


def build_data() -> list[Path]:
    """Writes data/sets/<id>.json and data/sets/index.json; returns the set files."""
    words = sorted(load_json(DATA / "words.json"), key=lambda w: w["rank"])
    sets = build_sets(words)
    index = []
    files = []
    for s, spec in zip(sets, SETS):
        path = DIST / "data" / "sets" / f"{s['id']}.json"
        write_json(path, s)
        files.append(path)
        index.append(
            {
                "id": s["id"],
                "title": s["title"],
                "file": path.name,
                "default": spec["default"],
                "count": len(s["words"]),
            }
        )
        print(f"set {s['id']}: {len(s['words'])} words, {path.stat().st_size // 1024} KB")
    write_json(DIST / "data" / "sets" / "index.json", index)
    return files


def fail(message: str) -> NoReturn:
    """Ends a failed build: no output folder is left behind, old or half-written."""
    if DIST.exists():
        shutil.rmtree(DIST)
    raise SystemExit(message)


def check_sets(files: list[Path], what: str, rejected_fails: bool = False) -> None:
    """Runs the app's own set check (CHECK_SETS) on set files. A file that fails the check is a warning, or fails
    the build with `rejected_fails` (the built-in sets: the app could not start with them); a check that cannot run
    or crashes (any exit but 0 and CHECK_SETS_REJECTED) fails the build, so the check is never skipped without
    notice."""
    if not files:
        return
    node = shutil.which("node")
    if not node:
        fail(f"{what}: node not found, the set check cannot run")
    res = subprocess.run(
        [node, "--import", TS_REGISTER, str(CHECK_SETS), *map(str, files)], capture_output=True, text=True, check=False
    )
    if res.returncode not in (0, CHECK_SETS_REJECTED):
        print(res.stdout + res.stderr, end="", file=sys.stderr)
        fail(f"{what}: the set check crashed (exit {res.returncode})")
    # examples of a verb that are shown on the card only (an infinitive after a modal verb, a participle) are
    # expected in the built-in sets: counted, not listed
    card_only = 0
    for line in (res.stdout + res.stderr).splitlines():
        if CARD_ONLY in line:
            card_only += 1
            continue
        print(line if res.returncode == 0 else f"WARN {what}: {line}")
    if card_only:
        print(f"{what}: {card_only} verbs have examples that are shown on the card only")
    if res.returncode == CHECK_SETS_REJECTED and rejected_fails:
        fail(f"{what}: rejected by the app's set check")


def copy_own_sets() -> list[Path]:
    """sets/*.json (the owner's own sets) copied unchanged to <dist>/sets/: not precached, not in the version."""
    src = sorted(OWN_SETS.glob("*.json"))
    if not src:
        return []
    (DIST / "sets").mkdir(parents=True, exist_ok=True)
    for p in src:
        shutil.copyfile(p, DIST / "sets" / p.name)
    print(f"own sets: {len(src)} copied to {(DIST / 'sets').as_posix()}")
    return src


def build_vite() -> None:
    """A fresh DIST with Vite's build of the page and public/ (VITE_CONFIG). Only the pinned Vite of node_modules/ runs
    (`npx --no`: never a download). A failed Vite build fails the build and leaves no DIST behind."""
    if DIST.exists():
        shutil.rmtree(DIST)
    npx = shutil.which("npx")
    if not npx or not (ROOT / "node_modules" / ".bin" / "vite").exists():
        raise SystemExit("vite not installed (node_modules/.bin/vite): run `make setup` (npm ci) first")
    # --bypass-lock: Vite refuses a second build of the project at once, but each build here has its own DIST (the
    # unit tests build into temporary folders in parallel)
    cmd = [npx, "--no", "vite", "build", "--bypass-lock", "--config", str(VITE_CONFIG), "--outDir", str(DIST)]
    res = subprocess.run(cmd, cwd=ROOT, check=False)
    if res.returncode != 0:
        fail(f"vite build failed (exit {res.returncode})")


def drop_dotfiles() -> None:
    """Vite copies every file of public/, dotfiles too (an editor's swap file, .DS_Store, .gitkeep): none is built, so
    none is precached or in the version."""
    for p in sorted(DIST.rglob(".*"), reverse=True):  # a dotfile inside a dot folder before the folder
        if p.is_dir() and not p.is_symlink():
            shutil.rmtree(p)
        elif p.exists() or p.is_symlink():
            p.unlink()


def copy_app() -> None:
    # the set format description, linked from the Sets screen (plain text, so a phone shows it)
    shutil.copyfile(ROOT / "docs" / "SET_FORMAT.md", DIST / "set-format.txt")


def app_files() -> list[str]:
    files = [p.relative_to(DIST).as_posix() for p in DIST.rglob("*") if p.is_file()]
    return sorted(f for f in files if f not in ("sw.js", "js/version.js") and not f.startswith("sets/"))


def build_sw() -> None:
    files = app_files()
    h = hashlib.sha256()
    for rel in files:
        h.update(rel.encode())
        h.update((DIST / rel).read_bytes())
    version = h.hexdigest()[:10]
    # the path the bundle (js/*.js) imports as "./version.js"
    (DIST / "js").mkdir(parents=True, exist_ok=True)
    (DIST / "js" / "version.js").write_text(f'export const VERSION = "{version}";\n', encoding="utf-8")
    assets = ["./", "js/version.js"] + [f for f in files if f != "index.html"]
    tpl = SW_TEMPLATE.read_text(encoding="utf-8")
    sw = tpl.replace("__VERSION__", version).replace("__ASSETS__", json.dumps(assets, indent=2))
    (DIST / "sw.js").write_text(sw, encoding="utf-8")
    print(f"version {version}, {len(assets)} precached files")


def main() -> None:
    global DIST
    if len(sys.argv) > 1:
        DIST = Path(sys.argv[1]).resolve()
    build_vite()
    drop_dotfiles()
    copy_app()
    built = build_data()
    build_sw()
    check_sets(built, "built-in set", rejected_fails=True)
    check_sets(copy_own_sets(), "own set (sets/)")
    print(f"built {DIST}")


if __name__ == "__main__":
    main()
