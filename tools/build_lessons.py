#!/usr/bin/env python3
"""Build sets/artsiom-a1-lessons.json from data/lessons/artsiom-a1-lessons/ (words.json + examples/<id>.json).

Usage: python3 tools/build_lessons.py [--out sets/artsiom-a1-lessons.json]

Every word of words.json gets `ex` from examples/<word id>.json in file order, or `ex: []` when there is no
file yet; a past card (`"pos": "past"`, DESIGN 16) too, with its `of`, `pret`, `aux`, `pp` and `wrong` as written. A
sentence card (`"pos": "sentence"`, DESIGN 15) has no examples and gets no `ex`. The fields that only
the tools read (SOURCE_FIELDS: `from`, the built-in word a word was copied from) are left out of the set file.
The output is formatted with the repository's Prettier when it is installed (so `make check` stays green) and then
checked with the app's own set check (tools/check_sets.mjs, through the .ts hook as the Makefile runs it) when
node is available.
This script does not validate the sentences: run tools/validate_lessons.py for that.
"""

import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LESSONS = ROOT / "data" / "lessons" / "artsiom-a1-lessons"
DEFAULT_OUT = ROOT / "sets" / "artsiom-a1-lessons.json"
# fields of words.json for the tools only (validate_lessons.py), not part of the set format
SOURCE_FIELDS = ("from",)
SENTENCE_POS = "sentence"  # a sentence card: learned as a whole, no examples (validate_lessons.py checks it)


def build() -> tuple[dict, list[str], list[str]]:
    """The set, the ids of words without an example file, and problems that stop the build."""
    data = json.loads((LESSONS / "words.json").read_text(encoding="utf-8"))
    problems: list[str] = []
    missing: list[str] = []
    words = []
    for word in data["words"]:
        if word.get("pos") == SENTENCE_POS:
            words.append({k: v for k, v in word.items() if k not in SOURCE_FIELDS})
            continue
        path = LESSONS / "examples" / f"{word['id']}.json"
        ex: list = []
        if path.exists():
            try:
                ex = json.loads(path.read_text(encoding="utf-8"))
            except ValueError as e:
                problems.append(f"{path.relative_to(ROOT)}: {e}")
            if not isinstance(ex, list):
                problems.append(f"{path.relative_to(ROOT)}: not a JSON list")
                ex = []
        else:
            missing.append(word["id"])
        words.append({**{k: v for k, v in word.items() if k not in SOURCE_FIELDS}, "ex": ex})
    known = {w["id"] for w in data["words"]}
    for path in sorted((LESSONS / "examples").glob("*.json")):
        if path.stem not in known:
            problems.append(f"{path.relative_to(ROOT)}: no word with id {path.stem!r} in words.json")
    return {**data, "words": words}, missing, problems


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description="Merge words.json and the example files into the set file.")
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT, help="output file (default sets/artsiom-a1-lessons.json)")
    args = ap.parse_args(argv)
    out: Path = args.out.resolve()

    result, missing, problems = build()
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
