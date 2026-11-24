"""Build the app into dist/deutsch-a1/.

Usage: python3 tools/build_app.py [out-dir]   (default dist/deutsch-a1/, which may be served live)

Copies app/ (except the service worker template) and docs/SET_FORMAT.md (as set-format.txt), then writes
  data/sets/<id>.json   every built-in word set in the set file format (docs/SET_FORMAT.md, DESIGN 10.1):
                        words in rank order with gloss, forms, examples and their translations inside
  data/sets/index.json  [{ id, title, file, default, count }] in list order
  js/version.js, sw.js  version hash over all files, service worker precaching all of them
and copies the owner's own sets, sets/*.json, unchanged to <out>/sets/ (not precached, not in the version).
Every set file written or copied is run through the app's own check (tools/check_sets.mjs, needs node); a
file that fails it is reported with a warning.

The content files (data/glosses.json, data/forms.json, data/adjectives.json, data/examples/*.json,
data/translations/*.json) may be
missing, partial or even half-written while the content is being produced: whatever cannot be read is
skipped with a warning, and the app falls back to the raw source-list data.
"""

import hashlib
import json
import re
import shutil
import subprocess
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
APP = ROOT / "app"
DATA = ROOT / "data"
DIST = ROOT / "dist" / "deutsch-a1"  # served at /deutsch-a1/ (main() takes another one from the command line)
OWN_SETS = ROOT / "sets"  # the owner's own set files, served next to the app at sets/
SW_TEMPLATE = "sw.template.js"

# The built-in word sets. A word belongs to the first set whose rule matches it. `order` is the order number of
# the set's single group (DESIGN 10.5): the owner's own sets with smaller numbers come first.
# A later set (A2, ...) is one more entry here plus its words; the app needs no change.
SETS: list[dict[str, Any]] = [
    {
        "id": "a1-core",
        "title": {"ru": "A1: основные слова", "en": "A1: core words"},
        "default": True,
        "order": 1000,
        "rule": lambda w: bool(w.get("important")),
    },
    {
        "id": "a1-extra",
        "title": {"ru": "A1: дополнительные слова", "en": "A1: additional words"},
        "default": False,
        "order": 2000,
        "rule": lambda w: not w.get("important"),
    },
]
ADJ_ENDINGS = ["e", "er", "es", "en", "em"]
WORD_RE = re.compile(r"[^\W\d_]+(?:-[^\W\d_]+)*")
MARK_RE = re.compile(r"\[\[(.+?)\]\]")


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
        print(f"{what}: {path.relative_to(ROOT)} missing, using the raw source-list data")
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


def mark_source_sentence(sentence: str, answer: str) -> str:
    """Marks the answer in a source-list example: the phrase itself, or the word that equals the answer or
    shares a case-insensitive prefix of at least 4 letters with it (the longest such prefix wins).
    Returns the sentence unchanged when nothing matches."""
    low, ans = sentence.lower(), answer.lower()
    if " " in answer:
        i = low.find(ans)
        return sentence if i < 0 else f"{sentence[:i]}[[{sentence[i:i + len(answer)]}]]{sentence[i + len(answer):]}"
    best: tuple[int, re.Match[str]] | None = None
    for m in WORD_RE.finditer(sentence):
        tok = m.group().lower()
        if tok == ans:
            best = (10_000, m)
            break
        n = 0
        while n < min(len(tok), len(ans)) and tok[n] == ans[n]:
            n += 1
        if n >= 4 and (best is None or n > best[0]):
            best = (n, m)
    if best is None:
        return sentence
    m = best[1]
    return f"{sentence[:m.start()]}[[{m.group()}]]{sentence[m.end():]}"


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
    """data/translations/*.json merged: { id: { sentence as in the examples (or raw source-list sentence): ru } }."""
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

    A word gets the content sentences, else its source-list examples with the word marked. A translation is looked
    up by the sentence as the content has it (with [[ ]] marks), and for a source-list example by the raw source-list
    sentence; a sentence without one gets null. Words without any translation are left out of the second map.
    """
    examples: dict[str, list[str]] = {}
    examples_ru: dict[str, list[str | None]] = {}
    for w in words:
        wid = w["id"]
        if wid in content:
            pairs = [(s, s) for s in content[wid]]
        elif w["source_examples"]:
            pairs = [(mark_source_sentence(s, w["answer"]), s) for s in w["source_examples"]]
        else:
            continue
        examples[wid] = [shipped for shipped, _ in pairs]
        tr = translations.get(wid, {})
        ru = [tr.get(source) for _, source in pairs]
        if any(ru):
            examples_ru[wid] = ru
    return examples, examples_ru


def set_of(w: dict[str, Any]) -> str:
    for s in SETS:
        rule: Callable[[dict[str, Any]], bool] = s["rule"]
        if rule(w):
            return s["id"]
    raise SystemExit(f"word {w['id']} belongs to no set")


def word_forms(words: list[dict[str, Any]], forms: dict[str, Any], adjectives: set[str]) -> dict[str, list[str]]:
    """{ id: [form, ...] }: the content forms, plus the adjective endings of adjectives."""
    out: dict[str, list[str]] = {}
    for w in words:
        wid = w["id"]
        base = forms.get(wid)
        lst = [f for f in base if isinstance(f, str) and f.strip()] if isinstance(base, list) else []
        if wid in adjectives:
            stems = lst or [w["answer"]]
            lst = lst + [s + e for s in stems[:1] for e in ADJ_ENDINGS]
        if lst:
            out[wid] = list(dict.fromkeys(lst))
    return out


def set_word(
    w: dict[str, Any],
    gloss: Any,
    forms: list[str] | None,
    examples: list[str] | None,
    examples_ru: list[str | None] | None,
) -> dict[str, Any]:
    """A word of the set file format (docs/SET_FORMAT.md); empty optional fields are left out."""
    out: dict[str, Any] = {
        "id": w["id"],
        "w": w["answer"],
        "ru": gloss.strip() if isinstance(gloss, str) and gloss.strip() else w["ru"],
        "pos": w["pos"],
    }
    if w["articles"]:
        out["a"] = w["articles"]
    if w["plural"]:
        out["pl"] = w["plural"]
    if w["feminine"]:
        out["fem"] = w["feminine"]
    if forms:
        out["forms"] = forms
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
    content = load_examples(ids)
    translations = load_translations(ids)
    examples, examples_ru = ship_examples(words, content, translations)

    source_only = [wid for wid in examples if wid not in content]
    unmarked = sum(1 for wid in source_only for s in examples[wid] if not MARK_RE.search(s))
    n_gloss = sum(1 for w in words if isinstance(glosses.get(w["id"]), str))
    print(f"words: {len(words)}, {n_gloss} clean glosses, {len(forms)} with forms")
    print(
        f"examples: {len(content)} words with content sentences, {len(source_only)} with source-list examples only "
        f"({unmarked} of those sentences unmarked), {len(words) - len(examples)} without any"
    )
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
                        w, glosses.get(w["id"]), forms.get(w["id"]), examples.get(w["id"]), examples_ru.get(w["id"])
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


def check_sets(files: list[Path], what: str) -> None:
    """Runs the app's own set check (tools/check_sets.mjs) on set files; a bad file is a warning, not an error."""
    if not files:
        return
    node = shutil.which("node")
    if not node:
        print(f"WARN {what}: node not found, set files not checked")
        return
    res = subprocess.run(
        [node, str(ROOT / "tools" / "check_sets.mjs"), *map(str, files)], capture_output=True, text=True, check=False
    )
    for line in (res.stdout + res.stderr).splitlines():
        print(line if res.returncode == 0 else f"WARN {what}: {line}")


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


def copy_app() -> None:
    if DIST.exists():
        shutil.rmtree(DIST)
    shutil.copytree(APP, DIST, ignore=shutil.ignore_patterns(SW_TEMPLATE, ".*"))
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
    (DIST / "js" / "version.js").write_text(f'export const VERSION = "{version}";\n', encoding="utf-8")
    assets = ["./", "js/version.js"] + [f for f in files if f != "index.html"]
    tpl = (APP / SW_TEMPLATE).read_text(encoding="utf-8")
    sw = tpl.replace("__VERSION__", version).replace("__ASSETS__", json.dumps(assets, indent=2))
    (DIST / "sw.js").write_text(sw, encoding="utf-8")
    print(f"version {version}, {len(assets)} precached files")


def main() -> None:
    global DIST
    if len(sys.argv) > 1:
        DIST = Path(sys.argv[1]).resolve()
    copy_app()
    built = build_data()
    build_sw()
    check_sets(built, "built-in set")
    check_sets(copy_own_sets(), "own set (sets/)")
    print(f"built {DIST}")


if __name__ == "__main__":
    main()
