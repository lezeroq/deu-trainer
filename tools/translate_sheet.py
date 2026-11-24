"""Helper for translating the example sentences into Russian.

  python3 tools/translate_sheet.py show <file> [first] [count]   print sentences of words first..first+count-1
  python3 tools/translate_sheet.py merge                          build data/translations/<file>.json, report gaps

<file> is an example file number ("007") or "source" (source-list sentences of words without generated examples).
Translators write lines "<key><TAB><Russian>" into data/translations/work/<file>-<anything>.txt, where <key>
is the "w0007:3" printed by show. merge matches them to the current sentences by key.
"""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TR = ROOT / "data/translations"


def sources() -> dict[str, dict[str, list[str]]]:
    out = {p.stem: json.loads(p.read_text()) for p in sorted((ROOT / "data/examples").glob("*.json"))}
    have = {wid for d in out.values() for wid in d}
    words = json.loads((ROOT / "data/words.json").read_text())
    out["source"] = {w["id"]: w["source_examples"] for w in words if w["id"] not in have and w["source_examples"]}
    return out


def show(name: str, first: int, count: int) -> None:
    words = {w["id"]: w for w in json.loads((ROOT / "data/words.json").read_text())}
    gloss = json.loads((ROOT / "data/glosses.json").read_text())
    data = sources()[name]
    ids = list(data)
    print(f"# {name}: words {first}..{min(len(ids), first + count) - 1} of {len(ids)}")
    for wid in ids[first : first + count]:
        print(f"## {wid} {words[wid]['answer']} = {gloss.get(wid, words[wid]['ru'])}")
        for i, s in enumerate(data[wid]):
            print(f"{wid}:{i}\t{s}")


def merge() -> int:
    lines: dict[str, str] = {}
    for p in sorted((TR / "work").glob("*.txt")):
        for n, line in enumerate(p.read_text().splitlines(), 1):
            if not line.strip():
                continue
            key, sep, ru = line.partition("\t")
            if not sep or not ru.strip():
                print(f"{p.name}:{n}: not '<key><TAB><text>': {line[:60]!r}")
                continue
            lines[key.strip()] = ru.strip()
    missing = 0
    for name, data in sources().items():
        out, gaps = {}, []
        for wid, sentences in data.items():
            for i, s in enumerate(sentences):
                ru = lines.get(f"{wid}:{i}")
                if ru:
                    out.setdefault(wid, {})[s] = ru
                else:
                    gaps.append(f"{wid}:{i}")
        if out:
            (TR / f"{name}.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
        total = sum(map(len, data.values()))
        print(f"{name}: {total - len(gaps)}/{total} translated" + (f", missing e.g. {', '.join(gaps[:5])}" if gaps else ""))
        missing += len(gaps)
    print(f"missing in total: {missing}")
    return 1 if missing else 0


if __name__ == "__main__":
    if sys.argv[1] == "show":
        show(sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 0, int(sys.argv[4]) if len(sys.argv) > 4 else 10**6)
    else:
        sys.exit(merge())
