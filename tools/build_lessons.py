#!/usr/bin/env python3
"""Build sets/<set id>.json from data/lessons/<set id>/ (words.json + examples/<id>.json).

Usage: python3 tools/build_lessons.py [--set artsiom-a1-lessons] [--out sets/<set id>.json]

--set names the folder under data/lessons/ (default artsiom-a1-lessons); the `id` of its words.json must be the same.

Every word of words.json gets `ex` from examples/<word id>.json in file order, or `ex: []` when there is no
file yet; a past card (`"pos": "past"`, DESIGN 16) too, with its `of`, `pret`, `aux`, `pp` and `wrong` as written. A
sentence card (`"pos": "sentence"`, DESIGN 15) has no examples and gets no `ex`. The fields that only
the tools read (SOURCE_FIELDS: `from`, the built-in word a word was copied from) are left out of the set file.

`"mix": true` at the top of words.json mixes the groups (mix_groups). It is for this script only and is not written
to the set file; neither is `check`, the set's own rules for tools/validate_lessons.py (SOURCE_KEYS). Every group
gets the smallest `order` of the groups, so the app mixes them word by word (DESIGN 10.5), and the words are written
in an even spread: the i-th of a group's n words (0-based, in file order) gets the key (i + 0.5) / n, and the words
are sorted by (key, the group's own order, position in words.json). A past card that lands before its verb (`of`)
then moves to right after it. Without `mix`, or with `false`, the words keep the
order of words.json and the groups their own orders. With `mix`, a group without `order` or a word without `group`
(both optional in the set format) is a problem that stops the build.

The output is formatted with the repository's Prettier when it is installed (so `make check` stays green) and then
checked with the app's own set check (tools/check_sets.mjs, through the .ts hook as the Makefile runs it) when
node is available.
This script does not validate the sentences: run tools/validate_lessons.py for that.
"""

import argparse
import json
import re
import shutil
import subprocess
import sys
from fractions import Fraction
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LESSONS_ROOT = ROOT / "data" / "lessons"  # a set's source is the folder of its id here
DEFAULT_SET = "artsiom-a1-lessons"
LESSONS = LESSONS_ROOT / DEFAULT_SET
OWN_SETS = ROOT / "sets"  # a set's file is written to sets/<set id>.json
SET_ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,39}$")  # a set id (the app's sets.ID_RE)
# fields of words.json for the tools only (validate_lessons.py), not part of the set format
SOURCE_FIELDS = ("from",)
# top-level fields of words.json for the tools only, not part of the set format: `mix` for this script, `check` (the
# set's own rules) for validate_lessons.py
SOURCE_KEYS = ("mix", "check")
SENTENCE_POS = "sentence"  # a sentence card: learned as a whole, no examples (validate_lessons.py checks it)
PAST_POS = "past"  # a past card: `of` is the id of its verb (validate_lessons.py checks it)


def mix_groups(groups: list[dict], words: list[dict]) -> tuple[list[dict], list[dict]]:
    """The groups at one order (the smallest) and the words in an even spread, every past card after its verb."""
    order = {g["id"]: g["order"] for g in groups}
    lowest = min(order.values(), default=0)
    positions: dict[str, list[int]] = {}
    for pos, word in enumerate(words):
        positions.setdefault(word["group"], []).append(pos)
    key: dict[int, Fraction] = {}
    for members in positions.values():
        for i, pos in enumerate(members):
            key[pos] = Fraction(2 * i + 1, 2 * len(members))  # (i + 0.5) / n, exact
    spread = sorted(range(len(words)), key=lambda pos: (key[pos], order.get(words[pos]["group"], lowest), pos))
    return [{**g, "order": lowest} for g in groups], past_after_verb([words[pos] for pos in spread])


def past_after_verb(words: list[dict]) -> list[dict]:
    """The words in the same order, except that a past card before its verb moves to right after it (past cards
    moved to the same verb keep their order). A card whose `of` names no word of the list stays where it is."""
    where = {w["id"]: pos for pos, w in enumerate(words)}

    def verb_after(word: dict) -> str | None:
        of = word.get("of") if word.get("pos") == PAST_POS else None
        return of if of in where and where[of] > where[word["id"]] else None

    held: dict[str, list[dict]] = {}
    out: list[dict] = []

    def put(word: dict) -> None:
        out.append(word)
        for card in held.pop(word["id"], []):
            put(card)  # a card whose `of` is itself a held card follows that card

    for word in words:
        of = verb_after(word)
        if of is not None:
            held.setdefault(of, []).append(word)
        else:
            put(word)
    return out


def build(lessons: Path = LESSONS) -> tuple[dict, list[str], list[str]]:
    """The set, the ids of words without an example file, and problems that stop the build."""
    data = json.loads((lessons / "words.json").read_text(encoding="utf-8"))
    problems: list[str] = []
    missing: list[str] = []
    words = []
    for word in data["words"]:
        if word.get("pos") == SENTENCE_POS:
            words.append({k: v for k, v in word.items() if k not in SOURCE_FIELDS})
            continue
        path = lessons / "examples" / f"{word['id']}.json"
        ex: list = []
        if path.exists():
            try:
                ex = json.loads(path.read_text(encoding="utf-8"))
            except ValueError as e:
                problems.append(f"{shown(path)}: {e}")
            if not isinstance(ex, list):
                problems.append(f"{shown(path)}: not a JSON list")
                ex = []
        else:
            missing.append(word["id"])
        words.append({**{k: v for k, v in word.items() if k not in SOURCE_FIELDS}, "ex": ex})
    known = {w["id"] for w in data["words"]}
    for path in sorted((lessons / "examples").glob("*.json")):
        if path.stem not in known:
            problems.append(f"{shown(path)}: no word with id {path.stem!r} in words.json")
    mix = data.get("mix", False)
    if not isinstance(mix, bool):
        problems.append(f"{shown(lessons / 'words.json')}: mix must be true or false")
    result = {k: v for k, v in data.items() if k not in SOURCE_KEYS}
    if mix is True:
        # both are optional in the set format, but mixing reads them
        source = shown(lessons / "words.json")
        no_order = [str(g.get("id")) for g in data.get("groups", []) if "order" not in g]
        no_group = [str(w.get("id")) for w in data["words"] if "group" not in w]
        if no_order:
            problems.append(f"{source}: mix needs an order for every group: {', '.join(no_order)}")
        if no_group:
            problems.append(f"{source}: mix needs a group for every word: {', '.join(no_group)}")
        if not no_order and not no_group:
            groups, words = mix_groups(data.get("groups", []), words)
            result["groups"] = groups
    return {**result, "words": words}, missing, problems


def shown(path: Path) -> str:
    """A path as a problem names it: relative to the repository when it is in it."""
    return str(path.relative_to(ROOT)) if path.is_relative_to(ROOT) else str(path)


def set_id(value: str) -> str:
    """--set: a set id, which names its folder under data/lessons/."""
    if not SET_ID_RE.match(value):
        raise argparse.ArgumentTypeError(f"not a set id: {value!r}")
    return value


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description="Merge words.json and the example files into the set file.")
    ap.add_argument(
        "--set", type=set_id, default=DEFAULT_SET, help=f"the set, data/lessons/<id>/ (default {DEFAULT_SET})"
    )
    ap.add_argument("--out", type=Path, help="output file (default sets/<set id>.json)")
    args = ap.parse_args(argv)
    out: Path = (args.out or OWN_SETS / f"{args.set}.json").resolve()
    lessons = LESSONS_ROOT / args.set
    if not (lessons / "words.json").is_file():
        print(f"{shown(lessons / 'words.json')}: no such file")
        return 1

    result, missing, problems = build(lessons)
    if result.get("id") != args.set:
        problems.append(
            f"{shown(lessons / 'words.json')}: id {result.get('id')!r} is not the set's folder {args.set!r}"
        )
    for p in problems:
        print(p)
    if problems:
        print("not written")
        return 1
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    nex = sum(len(w.get("ex", [])) for w in result["words"])
    print(f"{out}: {len(result['words'])} words, {nex} examples")
    if missing:
        print(f"no examples yet ({len(missing)}): " + " ".join(missing))

    prettier = ROOT / "node_modules" / ".bin" / "prettier"
    if prettier.exists():
        subprocess.run([str(prettier), "--write", "--log-level", "warn", str(out)], cwd=ROOT, check=False)
    node = shutil.which("node")
    if not node:
        print("node not found: set check skipped")
        return 0
    register = (ROOT / "tools" / "ts-register.mjs").as_uri()  # the .ts hook (the Makefile's NODE)
    res = subprocess.run(
        [node, "--import", register, "tools/check_sets.mjs", str(out)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
    )
    sys.stdout.write(res.stdout + res.stderr)
    return res.returncode


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
