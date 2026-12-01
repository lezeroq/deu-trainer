"""Validate the word list and its per-word data files (part of `make check`).

Usage: python3 tools/validate_words.py

data/words.json is hand-maintained source data: the built-in words with their stable ids. Checked here:
  words.json       fields and types; ids w0001 ... unique and never reused; `set` one of the built-in sets of
                   tools/build_app.py; nouns have an article; ranks 1..N without gaps
  glosses.json     one Russian gloss for every word (Cyrillic, at most 40 characters), no unknown ids
  forms.json       forms for every word, no unknown ids; adjectives.json lists known ids
  conj.json        only verbs; slots ich du er wir ihr (at least two); a separable verb writes every form with
                   the same prefix; every part of a form is one of the word's forms in forms.json
Exit code 1 if there is any problem.
"""

import json
import re
import sys
from pathlib import Path
from typing import Any

from build_app import SETS, SLOTS

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
FIELDS = ["id", "answer", "pos", "set", "articles", "plural", "feminine", "zipf", "freq", "difficulty", "rank"]
POS = {
    "noun",
    "verb",
    "adj / adv / pronoun / prep / other",
    "phrase / expression",
    "determiner",
    "proper noun / language / sport",
    "prefix",
    "suffix",
    "interjection",
}
ID_RE = re.compile(r"^w\d{4}$")
FEMININE_RE = re.compile(r"^die \S+, -\S+$")
CYRILLIC = re.compile("[А-Яа-яЁё]")


def load(name: str) -> Any:
    return json.loads((DATA / name).read_text(encoding="utf-8"))


def check_words(words: Any) -> list[str]:
    if not isinstance(words, list):
        return ["words.json: not a list"]
    problems: list[str] = []
    sets = {s["id"] for s in SETS}
    seen: set[str] = set()
    ranks: list[int] = []
    for i, w in enumerate(words):
        where = f"words.json #{i + 1}"
        if not isinstance(w, dict):
            problems.append(f"{where}: not an object")
            continue
        if list(w) != FIELDS:
            problems.append(f"{where}: fields {list(w)} (expected {FIELDS})")
            continue
        wid = w["id"]
        where = f"words.json {wid}"
        if not isinstance(wid, str) or not ID_RE.match(wid) or wid in seen:
            problems.append(f"{where}: id not of the form w0001 or not unique")
        seen.add(str(wid))
        if not isinstance(w["answer"], str) or not w["answer"].strip() or w["answer"] != w["answer"].strip():
            problems.append(f"{where}: answer empty or padded")
        if w["pos"] not in POS:
            problems.append(f"{where}: unknown pos {w['pos']!r}")
        if w["set"] not in sets:
            problems.append(f"{where}: set {w['set']!r} is no built-in set")
        arts = w["articles"]
        if (
            not isinstance(arts, list)
            or not all(a in ("der", "die", "das") for a in arts)
            or len(set(arts)) != len(arts)
        ):
            problems.append(f"{where}: articles must be a list of der / die / das")
        elif w["pos"] == "noun" and not arts:
            problems.append(f"{where}: a noun without article")
        if w["plural"] is not None and (not isinstance(w["plural"], str) or not w["plural"].strip()):
            problems.append(f"{where}: plural must be a text or null")
        if w["feminine"] is not None and not (isinstance(w["feminine"], str) and FEMININE_RE.match(w["feminine"])):
            problems.append(f"{where}: feminine must look like 'die Lehrerin, -nen' or be null")
        for k in ("zipf", "freq", "difficulty"):
            if not isinstance(w[k], (int, float)) or w[k] < 0:
                problems.append(f"{where}: {k} must be a number >= 0")
        if not isinstance(w["freq"], (int, float)) or w["freq"] > 1 or w["difficulty"] > 1:
            problems.append(f"{where}: freq and difficulty are 0..1")
        if isinstance(w["rank"], int):
            ranks.append(w["rank"])
        else:
            problems.append(f"{where}: rank must be an integer")
    if sorted(ranks) != list(range(1, len(words) + 1)):
        problems.append("words.json: ranks are not 1..N without gaps and repeats")
    return problems


def check_files(words: list[dict[str, Any]]) -> list[str]:
    problems: list[str] = []
    byid = {w["id"]: w for w in words if isinstance(w, dict) and "id" in w}
    glosses, forms, adjectives, conj = (
        load("glosses.json"),
        load("forms.json"),
        load("adjectives.json"),
        load("conj.json"),
    )
    for wid in byid:
        g = glosses.get(wid)
        if not isinstance(g, str) or not CYRILLIC.search(g) or len(g) > 40 or g != g.strip():
            problems.append(f"glosses.json {wid} ({byid[wid]['answer']}): missing, not Russian or longer than 40")
        f = forms.get(wid)
        if not isinstance(f, list) or not f or not all(isinstance(x, str) and x.strip() for x in f):
            problems.append(f"forms.json {wid}: missing or not a list of forms")
    for name, data in (("glosses.json", glosses), ("forms.json", forms), ("conj.json", conj)):
        problems += [f"{name} {wid}: unknown word id" for wid in data if wid not in byid]
    problems += [f"adjectives.json {wid}: unknown word id" for wid in adjectives if wid not in byid]
    for wid, c in conj.items():
        if wid not in byid:
            continue
        where = f"conj.json {wid} ({byid[wid]['answer']})"
        if byid[wid]["pos"] != "verb":
            problems.append(f"{where}: not a verb")
        if not isinstance(c, dict) or len(c) < 2 or any(k not in SLOTS for k in c):
            problems.append(f"{where}: slots must be at least two of {', '.join(SLOTS)}")
            continue
        if not all(isinstance(v, str) and v.strip() and len(v.split()) <= 2 for v in c.values()):
            problems.append(f"{where}: a form is empty or has more than two parts")
            continue
        prefixes = {v.split()[1] if " " in v else "" for v in c.values()}
        if len(prefixes) > 1:
            problems.append(f"{where}: not every form has the same separable prefix")
        known = set(forms.get(wid, []))
        missing = sorted({t for v in c.values() for t in v.split()} - known)
        if missing:
            problems.append(f"{where}: not in forms.json: {', '.join(missing)}")
    return problems


def main() -> int:
    words = load("words.json")
    problems = check_words(words)
    if isinstance(words, list):
        problems += check_files(words)
    for p in problems:
        print(p)
    n = len(words) if isinstance(words, list) else 0
    print(f"validate_words: {n} words, {len(problems)} problem(s)")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
