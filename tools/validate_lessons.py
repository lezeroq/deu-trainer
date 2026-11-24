#!/usr/bin/env python3
"""Validate the example sentences of the set artsiom-a1-lessons (the gate for the sentence writers).

Usage: python3 tools/validate_lessons.py [verb ids...] [--count 50] [--min-slot 6] [--stats] [--list]

Inputs: data/lessons/artsiom-a1-lessons/words.json (the verbs, their `conj` and `forms`) and
data/lessons/artsiom-a1-lessons/examples/<verb id>.json = [["German with [[marks]]", "Русский перевод"], ...].
Without verb ids every verb that has a file is checked and the verbs without one are listed. Exit code 1 if
there is any problem. The brief for the writers is docs/design/LESSONS.md.

Checks per sentence:
 1. every token is allowed: a form of a word of the built-in lists (the rules of validate_examples.py:
    data/forms.json, adjective endings, the whitelist of names and numbers) or a form of one of the verbs
    of the set (`forms` and the parts of `conj`);
 2. the marks joined by a space are exactly one slot's present form of this verb (`[[bin]]`, or
    `[[stehe]] ... [[auf]]` for a separable verb); no unmarked finite form of this verb;
 3. 3-10 tokens, starts with a capital letter or digit, ends with . ? or !;
 4. a Russian translation: non-empty, Cyrillic, no [[marks]].
Per verb: exactly --count sentences, all different (ignoring marks and case), at least --min-slot sentences
for every slot (a form shared by two slots, like `steht`, counts for both). Across verbs: no sentence under
two verbs.
"""

import argparse
import json
import re
import sys
from pathlib import Path

from validate_examples import MARK_RE, OK_PUNCT, Vocab, scan, split_marks, tokens_of, unmarked_hits

ROOT = Path(__file__).resolve().parent.parent
LESSONS = ROOT / "data" / "lessons" / "artsiom-a1-lessons"
WORDS = LESSONS / "words.json"
EXAMPLES = LESSONS / "examples"
SLOTS = ("ich", "du", "er", "wir", "ihr")
CYRILLIC = re.compile("[А-Яа-яЁё]")
# subject pronouns next to the verb, for guessing the slot of a form that two slots share (statistics only)
PRONOUN_SLOTS = {
    "ich": ("ich",),
    "du": ("du",),
    "er": ("er",),
    "es": ("er",),
    "man": ("er",),
    "sie": ("er", "wir"),
    "wir": ("wir",),
    "ihr": ("ihr",),
}


def lower_first(s: str) -> str:
    return s[:1].lower() + s[1:]


class Verb:
    def __init__(self, word: dict):
        self.id: str = word["id"]
        self.conj: dict[str, str] = word["conj"]
        self.forms: list[str] = word.get("forms", [])
        self.prefix = ""
        for form in self.conj.values():
            if " " in form:
                self.prefix = form.split()[-1]
        # finite forms that must not stand unmarked: the finite parts, and the joined forms of a separable verb
        self.finite = {form.split()[0] for form in self.conj.values()}
        if self.prefix:
            self.finite |= {self.prefix + f for f in self.finite}

    def tokens(self) -> set[str]:
        out = set(self.forms)
        for form in self.conj.values():
            out |= set(form.split())
        return out

    def table(self) -> str:
        return ", ".join(f"{s} {self.conj[s]}" for s in SLOTS if s in self.conj)


def load_verbs() -> dict[str, Verb]:
    data = json.loads(WORDS.read_text(encoding="utf-8"))
    return {w["id"]: Verb(w) for w in data["words"] if w.get("conj")}


def plain_text(german: str) -> str:
    return MARK_RE.sub(lambda m: m.group(1), german)


def normalized(german: str) -> str:
    return " ".join(plain_text(german).lower().split())


def guess_slot(slots: list[str], german: str) -> str:
    """The slot the subject next to the verb points to; for statistics only."""
    if len(slots) == 1:
        return slots[0]
    toks: list[str] = []
    first = None
    for kind, text, _ in scan(german):
        for t in tokens_of(text):
            if kind == "m" and first is None:
                first = len(toks)
            toks.append(t.lower())
    if first is not None:
        for i in (first - 1, first + 1):
            if 0 <= i < len(toks):
                for slot in PRONOUN_SLOTS.get(toks[i], ()):
                    if slot in slots:
                        return slot
    return "er" if "er" in slots else slots[0]


class Checker:
    def __init__(self, verbs: dict[str, Verb]):
        self.verbs = verbs
        self.vocab = Vocab()
        self.own: set[str] = set()
        for v in verbs.values():
            self.own |= v.tokens()

    def token_ok(self, tok: str, start: bool) -> bool:
        if self.vocab.token_ok(tok, start) or tok in self.own:
            return True
        return start and tok[:1].isupper() and lower_first(tok) in self.own

    def sentence(self, verb: Verb, entry: object) -> tuple[list[str], list[str], str]:
        """Problems of one entry, the slots it counts for, and its German text."""
        if not isinstance(entry, list) or not entry or not all(isinstance(x, str) for x in entry):
            return ["not a list of strings [german, russian]"], [], json.dumps(entry, ensure_ascii=False)
        german = entry[0].replace("’", "'")
        problems: list[str] = []
        if len(entry) > 2:
            problems.append("more than two items")
        russian = entry[1].strip() if len(entry) > 1 else ""
        if not russian:
            problems.append("no Russian translation")
        elif not CYRILLIC.search(russian):
            problems.append("the translation has no Cyrillic letters")
        elif "[[" in russian or "]]" in russian:
            problems.append("[[marks]] in the translation")
        if (
            german.count("[[") != german.count("]]")
            or german.count("[") != 2 * german.count("[[")
            or german.count("]") != 2 * german.count("]]")
        ):
            return problems + ["unbalanced [[marks]]"], [], german
        plain, marks, stream, ptoks = split_marks(german)
        plain = plain.strip()
        if not plain:
            return problems + ["empty sentence"], [], german
        if not all(c.isalnum() or c in OK_PUNCT for c in plain):
            problems.append("unexpected characters")
        ntok = len(tokens_of(plain))
        if not 3 <= ntok <= 10:
            problems.append(f"{ntok} tokens (need 3-10)")
        if not (plain[0].isupper() or plain[0].isdigit()):
            problems.append("must start with a capital letter or digit")
        if plain[-1] not in ".?!":
            problems.append("must end with . ? or !")
        bad = [t for t, start in ptoks if not self.token_ok(t, start)]
        if bad:
            problems.append("TOKEN not allowed: " + ", ".join(bad))
        slots: list[str] = []
        if not marks:
            problems.append("no [[mark]]")
        else:
            joined = " ".join(text.strip() for text, _ in marks)
            candidates = {joined}
            if marks[0][1]:
                candidates.add(lower_first(joined))
            slots = [s for s in SLOTS if verb.conj.get(s) in candidates]
            if not slots:
                shown = " ".join(f"[[{text}]]" for text, _ in marks)
                hint = ""
                if verb.prefix:
                    hint = f"; separable: mark the finite part first and [[{verb.prefix}]] last"
                problems.append(f"marks {shown} are not one present form of {verb.id} ({verb.table()}){hint}")
        hits = unmarked_hits(stream, verb.finite)
        if hits:
            problems.append("unmarked form of the verb: " + ", ".join(hits))
        return problems, slots, german


def read_examples(path: Path) -> tuple[list | None, str]:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        return None, f"cannot read {path.name}: {e}"
    if not isinstance(data, list):
        return None, f"{path.name} is not a JSON list"
    return data, ""


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description="Validate the example sentences of the set artsiom-a1-lessons.")
    ap.add_argument("verbs", nargs="*", help="verb ids (default: every verb that has a file)")
    ap.add_argument("--count", type=int, default=50, help="sentences per verb (default 50)")
    ap.add_argument("--min-slot", type=int, default=6, help="minimum sentences per slot (default 6)")
    ap.add_argument("--stats", action="store_true", help="print per verb: count, per-slot counts")
    ap.add_argument("--list", action="store_true", help="print every sentence with the slot(s) it counts for")
    args = ap.parse_args(argv)

    verbs = load_verbs()
    checker = Checker(verbs)
    problems: list[str] = []
    files = {p.stem: p for p in sorted(EXAMPLES.glob("*.json"))}

    if args.verbs:
        targets = []
        for a in args.verbs:
            vid = Path(a).stem if a.endswith(".json") else a
            if vid not in verbs:
                problems.append(f"{vid}: not a verb of the set")
            elif vid not in files:
                problems.append(f"{vid}: no file {EXAMPLES.relative_to(ROOT)}/{vid}.json")
            else:
                targets.append(vid)
    else:
        targets = [vid for vid in verbs if vid in files]
        problems += [f"{stem}: {p.name} is not a verb of the set" for stem, p in files.items() if stem not in verbs]

    # every sentence on disk, for the check across verbs
    everything: dict[str, list] = {}
    for vid, path in files.items():
        data, err = read_examples(path)
        if data is None:
            if vid in targets:
                problems.append(f"{vid}: {err}")
            continue
        everything[vid] = data
    owners: dict[str, set[str]] = {}
    for vid, data in everything.items():
        for entry in data:
            if isinstance(entry, list) and entry and isinstance(entry[0], str):
                owners.setdefault(normalized(entry[0].replace("’", "'")), set()).add(vid)

    nsent = 0
    stats: list[str] = []
    for vid in targets:
        if vid not in everything:
            continue
        verb = verbs[vid]
        counts = {s: 0 for s in SLOTS if s in verb.conj}
        guessed = dict(counts)
        shared = False
        seen: dict[str, int] = {}
        data = everything[vid]
        for n, entry in enumerate(data, 1):
            nsent += 1
            errs, slots, german = checker.sentence(verb, entry)
            key = normalized(german)
            if key in seen:
                errs.append(f"same sentence as #{seen[key]}")
            else:
                seen[key] = n
            others = owners.get(key, set()) - {vid}
            if others:
                errs.append("same sentence also under " + ", ".join(sorted(others)))
            problems += [f"{vid} #{n}: {e} — {german}" for e in errs]
            for s in slots:
                counts[s] += 1
            if slots:
                guessed[guess_slot(slots, german)] += 1
                shared = shared or len(slots) > 1
            if args.list:
                print(f"{vid} #{n} [{'/'.join(slots) or '-'}] {german}")
        if len(data) != args.count:
            problems.append(f"{vid}: {len(data)} sentences (need {args.count})")
        few = [f"{s} {c}" for s, c in counts.items() if c < args.min_slot]
        if few:
            problems.append(f"{vid}: fewer than {args.min_slot} sentences for slot " + ", ".join(few))
        line = f"{vid}: {len(data)} sentences | " + ", ".join(f"{s} {c}" for s, c in counts.items())
        if shared:
            line += " | by subject: " + ", ".join(f"{s} {c}" for s, c in guessed.items())
        stats.append(line)

    if args.stats:
        print("\n".join(stats))
    for p in problems:
        print(p)
    missing = [vid for vid in verbs if vid not in files]
    if not args.verbs and missing:
        print(f"no file yet ({len(missing)}): " + " ".join(missing))
    print(f"checked {nsent} sentences of {len(targets)} verb(s): {len(problems)} problem(s)")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
