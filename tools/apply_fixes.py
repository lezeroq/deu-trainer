"""Apply proofreading fixes to data/examples/*.json.

Usage: python3 tools/apply_fixes.py data/review/<name>.json [--write]

A fix file is a JSON list of {"id": "w0007", "old": "<sentence exactly as in the examples>",
"new": "<corrected sentence, with [[ ]] marks>" or null to delete the sentence, "why": "<short reason>"}.
Without --write the fixes are applied to a temporary copy and checked with validate_examples.py;
with --write the example files are changed, but only if that check passes.
"""

import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EX = ROOT / "data/examples"


def apply(fixes: list[dict], folder: Path) -> list[str]:
    problems = []
    files = {p: json.loads(p.read_text()) for p in sorted(folder.glob("*.json"))}
    where = {wid: p for p, d in files.items() for wid in d}
    for n, f in enumerate(fixes, 1):
        wid, old, new = f.get("id"), f.get("old"), f.get("new")
        if wid not in where:
            problems.append(f"fix {n}: unknown id {wid}")
            continue
        sentences = files[where[wid]][wid]
        if old not in sentences:
            problems.append(f"fix {n}: {wid} has no sentence {old!r}")
        elif new is None:
            sentences.remove(old)
        else:
            sentences[sentences.index(old)] = new
    for p, d in files.items():
        p.write_text(json.dumps(d, ensure_ascii=False, indent=1) + "\n")
    return problems


def main() -> int:
    fixes = json.loads(Path(sys.argv[1]).read_text())
    write = "--write" in sys.argv
    with tempfile.TemporaryDirectory() as tmp:
        copy = Path(tmp) / "examples"
        shutil.copytree(EX, copy)
        problems = apply(fixes, copy)
        for p in problems:
            print(p)
        run = subprocess.run(
            [sys.executable, str(ROOT / "tools/validate_examples.py"), *map(str, sorted(copy.glob("*.json")))],
            capture_output=True,
            text=True,
        )
        print(run.stdout.strip()[-3000:])
        if problems or run.returncode:
            print("NOT OK: nothing written")
            return 1
        if write:
            shutil.rmtree(EX)
            shutil.copytree(copy, EX)
    print(f"OK: {len(fixes)} fixes {'written' if write else 'would apply cleanly (run with --write to apply)'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
