#!/usr/bin/env python3
"""Validate the example sentences of the set artsiom-a1-lessons (the gate for the sentence writers).

Usage: python3 tools/validate_lessons.py [word ids...] [--count 50] [--min-slot 6] [--stats] [--list]

Inputs: data/lessons/artsiom-a1-lessons/words.json (the words, a verb's `conj` and `forms`) and
data/lessons/artsiom-a1-lessons/examples/<word id>.json = [["German with [[marks]]", "Русский перевод"], ...].
Without word ids every word that has a file is checked and the words without one are listed. Exit code 1 if
there is any problem. The brief for the writers is docs/design/LESSONS.md.

A word has one of two sources, and each has its own rules:

- Written for this set (no `from`). Per sentence:
   1. every token is allowed: a form of a word of the built-in lists (the rules of validate_examples.py:
      data/forms.json, adjective endings, the whitelist of names and numbers) or a form of one of the words
      of the set (`w`, `pl`, `forms` and the parts of `conj`);
   2. a verb with `conj`: the marks joined by a space are exactly one slot's present form of this verb
      (`[[bin]]`, or `[[stehe]] ... [[auf]]` for a separable verb); no unmarked finite form of this verb.
      Any other word: every mark is a form of the word (`w`, `pl`, `forms`); no unmarked form of it;
   3. 3-10 tokens, starts with a capital letter or digit, ends with . ? or !;
   4. a Russian translation: non-empty, Cyrillic, no [[marks]].
  Per verb: exactly --count sentences, at least --min-slot sentences for every slot (a form shared by two
  slots, like `steht`, counts for both). Per other word: at least 5 sentences with exactly one mark.
- Copied from a built-in set (`"from": "<set id>:<word id>"` of data/words.json, whose word is `w`): its
  sentences are the built-in ones, and they pass the rules the built-in sentences pass (validate_examples.py):
  tokens of the built-in lists only, 2-10 tokens, every mark a form of the built-in word and none unmarked,
  a translation; per verb at least 6 sentences for each slot (a shared form counts for the slot its subject
  names), per other word at least 5 sentences with exactly one mark.

Every word: its sentences all different (ignoring marks and case). Across words of the same source: no
sentence under two words (a copied sentence may also be under a written word: neither is changed for it).

A sentence card (`"pos": "sentence"`, DESIGN 15) is learned as a whole and has no examples file. Its `w` ends with
. ! or ?, its `ru` is Cyrillic, and it is not a verb (no `conj`) and not copied (no `from`). Sentence cards are
always checked, also when they are not named; a named one is checked without a file. A sentence card's words do
not widen the words allowed in the sentences.
"""

import argparse
import json
import re
import sys
from pathlib import Path

from validate_examples import MARK_RE, OK_PUNCT, Vocab, form_matches, scan, split_marks, tokens_of, unmarked_hits

ROOT = Path(__file__).resolve().parent.parent
LESSONS = ROOT / "data" / "lessons" / "artsiom-a1-lessons"
WORDS = LESSONS / "words.json"
EXAMPLES = LESSONS / "examples"
SLOTS = ("ich", "du", "er", "wir", "ihr")
SENTENCE_POS = "sentence"  # a sentence card (DESIGN 15): learned as a whole, no examples
CYRILLIC = re.compile("[А-Яа-яЁё]")
FROM_RE = re.compile(r"^([a-z0-9][a-z0-9-]*):(\S+)$")
MIN_SINGLE = 5  # sentences with exactly one mark for a word without conj (the gap exercise, validate_examples.py)
MIN_SLOT_COPIED = 6  # validate_examples.py's MIN_SLOT
# subject pronouns next to the verb, for guessing the slot of a form that two slots share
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


class Word:
    def __init__(self, word: dict):
        self.id: str = word["id"]
        self.w: str = word["w"]
        self.source: str | None = word.get("from")
        self.ru: str = word.get("ru", "")
        self.is_sentence = word.get("pos") == SENTENCE_POS
        self.conj: dict[str, str] = word.get("conj") or {}
        self.forms: list[str] = word.get("forms", [])
        self.own_forms = {self.w, *self.forms} | ({word["pl"]} if word.get("pl") else set())
        self.prefix = ""
        for form in self.conj.values():
            if " " in form:
                self.prefix = form.split()[-1]
        # finite forms that must not stand unmarked: the finite parts, and the joined forms of a separable verb
        self.finite = {form.split()[0] for form in self.conj.values()}
        if self.prefix:
            self.finite |= {self.prefix + f for f in self.finite}

    def tokens(self) -> set[str]:
        out: set[str] = set()
        for form in self.own_forms | set(self.conj.values()):
            out |= set(form.split()) | set(tokens_of(form))
        return out

    def table(self) -> str:
        return ", ".join(f"{s} {self.conj[s]}" for s in SLOTS if s in self.conj)


def load_words() -> dict[str, Word]:
    data = json.loads(WORDS.read_text(encoding="utf-8"))
    return {w["id"]: Word(w) for w in data["words"]}


def plain_text(german: str) -> str:
    return MARK_RE.sub(lambda m: m.group(1), german)


def normalized(german: str) -> str:
    return " ".join(plain_text(german).lower().split())


def guess_slot(slots: list[str], german: str) -> str:
    """The slot the subject next to the verb points to (statistics; the slot count of a copied verb)."""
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
    def __init__(self, words: dict[str, Word]):
        self.words = words
        self.vocab = Vocab()
        # the words of the set (DESIGN 15: not a sentence card's, whose words are no vocabulary of the set)
        self.own: set[str] = set()
        for w in words.values():
            if not w.is_sentence:
                self.own |= w.tokens()

    def token_ok(self, tok: str, start: bool) -> bool:
        if self.vocab.token_ok(tok, start) or tok in self.own:
            return True
        return start and tok[:1].isupper() and lower_first(tok) in self.own

    def source_problem(self, word: Word) -> str:
        """Why a copied word's `from` names no built-in word for it ("" if it does)."""
        m = FROM_RE.match(word.source or "")
        src = self.vocab.words.get(m.group(2)) if m else None
        if not m or not src or src.get("set") != m.group(1):
            return f"from {word.source!r} is no word of data/words.json (<set id>:<word id>)"
        if src["answer"] != word.w:
            return f"from {word.source}: the built-in word is {src['answer']!r}, not {word.w!r}"
        return ""

    def sentence(self, word: Word, entry: object) -> tuple[list[str], list[str], int, str]:
        """Problems of one entry, the slots it counts for, the number of its marks, and its German text."""
        if not isinstance(entry, list) or not entry or not all(isinstance(x, str) for x in entry):
            return ["not a list of strings [german, russian]"], [], 0, json.dumps(entry, ensure_ascii=False)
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
            return problems + ["unbalanced [[marks]]"], [], 0, german
        plain, marks, stream, ptoks = split_marks(german)
        plain = plain.strip()
        if not plain:
            return problems + ["empty sentence"], [], 0, german
        copied = word.source is not None
        if not all(c.isalnum() or c in OK_PUNCT for c in plain):
            problems.append("unexpected characters")
        ntok = len(tokens_of(plain))
        least = 2 if copied else 3
        if not least <= ntok <= 10:
            problems.append(f"{ntok} tokens (need {least}-10)")
        if not (plain[0].isupper() or plain[0].isdigit()):
            problems.append("must start with a capital letter or digit")
        if plain[-1] not in ".?!":
            problems.append("must end with . ? or !")
        if copied:
            bad = [t for t, start in ptoks if not self.vocab.token_ok(t, start)]
        else:
            bad = [t for t, start in ptoks if not self.token_ok(t, start)]
        if bad:
            problems.append("TOKEN not allowed: " + ", ".join(bad))
        slots: list[str] = []
        if not marks:
            problems.append("no [[mark]]")
        elif word.conj:
            joined = " ".join(text.strip() for text, _ in marks)
            candidates = {joined}
            if marks[0][1] or copied:
                candidates.add(lower_first(joined))
            slots = [s for s in SLOTS if word.conj.get(s) in candidates]
        if copied:
            m = FROM_RE.match(word.source or "")
            formset: set[str] = self.vocab.forms.get(m.group(2), set()) if m else set()
            problems += [
                f"mark [[{text}]] is not a form of {word.w}"
                for text, start in marks
                if not form_matches(text.strip(), formset, start)
            ]
            hits = unmarked_hits(stream, formset)
        elif word.conj:
            if marks and not slots:
                shown = " ".join(f"[[{text}]]" for text, _ in marks)
                hint = ""
                if word.prefix:
                    hint = f"; separable: mark the finite part first and [[{word.prefix}]] last"
                problems.append(f"marks {shown} are not one present form of {word.id} ({word.table()}){hint}")
            hits = unmarked_hits(stream, word.finite)
        else:
            problems += [
                f"mark [[{text}]] is not a form of {word.w}"
                for text, start in marks
                if not form_matches(text.strip(), word.own_forms, start)
            ]
            hits = unmarked_hits(stream, word.own_forms)
        if hits:
            problems.append(f"unmarked form of {'the verb' if word.conj else 'the word'}: " + ", ".join(hits))
        return problems, slots, len(marks), german


def sentence_card_problems(word: Word, has_file: bool) -> list[str]:
    """Problems of a sentence card (pos "sentence"): its own text and translation, no examples, no verb."""
    problems: list[str] = []
    if not word.w.strip() or word.w.strip()[-1] not in ".?!":
        problems.append("a sentence card's w must end with . ? or !")
    if not word.ru.strip():
        problems.append("a sentence card needs ru, its Russian translation")
    elif not CYRILLIC.search(word.ru):
        problems.append("a sentence card's ru has no Cyrillic letters")
    if word.conj:
        problems.append("a sentence card is not a verb: no conj")
    if word.source is not None:
        problems.append("a sentence card is written for the set: no from")
    if has_file:
        problems.append(f"a sentence card has no examples: remove {EXAMPLES.relative_to(ROOT)}/{word.id}.json")
    return [f"{word.id}: {p}" for p in problems]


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
    ap.add_argument("words", nargs="*", help="word ids (default: every word that has a file)")
    ap.add_argument("--count", type=int, default=50, help="sentences per verb written for the set (default 50)")
    ap.add_argument("--min-slot", type=int, default=6, help="minimum sentences per slot (default 6)")
    ap.add_argument("--stats", action="store_true", help="print per word: count, per-slot counts")
    ap.add_argument("--list", action="store_true", help="print every sentence with the slot(s) it counts for")
    args = ap.parse_args(argv)

    words = load_words()
    checker = Checker(words)
    problems: list[str] = []
    files = {p.stem: p for p in sorted(EXAMPLES.glob("*.json"))}

    cards = [wid for wid, w in words.items() if w.is_sentence]
    if args.words:
        targets = []
        for a in args.words:
            wid = Path(a).stem if a.endswith(".json") else a
            if wid not in words:
                problems.append(f"{wid}: not a word of the set")
            elif words[wid].is_sentence:
                pass  # checked below with every sentence card
            elif wid not in files:
                problems.append(f"{wid}: no file {EXAMPLES.relative_to(ROOT)}/{wid}.json")
            else:
                targets.append(wid)
    else:
        targets = [wid for wid in words if wid in files and not words[wid].is_sentence]
        problems += [f"{stem}: {p.name} is not a word of the set" for stem, p in files.items() if stem not in words]
    for wid in cards:
        problems += sentence_card_problems(words[wid], wid in files)

    # every sentence on disk, for the check across words of the same source
    everything: dict[str, list] = {}
    for wid, path in files.items():
        data, err = read_examples(path)
        if data is None:
            if wid in targets:
                problems.append(f"{wid}: {err}")
            continue
        everything[wid] = data
    owners: dict[tuple[bool, str], set[str]] = {}
    for wid, data in everything.items():
        copied = wid in words and words[wid].source is not None
        for entry in data:
            if isinstance(entry, list) and entry and isinstance(entry[0], str):
                owners.setdefault((copied, normalized(entry[0].replace("’", "'"))), set()).add(wid)

    nsent = 0
    stats: list[str] = []
    for wid in targets:
        if wid not in everything:
            continue
        word = words[wid]
        copied = word.source is not None
        if copied:
            err = checker.source_problem(word)
            if err:
                problems.append(f"{wid}: {err}")
        counts = {s: 0 for s in SLOTS if s in word.conj}
        guessed = dict(counts)
        shared = False
        single = 0
        seen: dict[str, int] = {}
        data = everything[wid]
        for n, entry in enumerate(data, 1):
            nsent += 1
            errs, slots, nmarks, german = checker.sentence(word, entry)
            key = normalized(german)
            if key in seen:
                errs.append(f"same sentence as #{seen[key]}")
            else:
                seen[key] = n
            others = owners.get((copied, key), set()) - {wid}
            if others:
                errs.append("same sentence also under " + ", ".join(sorted(others)))
            problems += [f"{wid} #{n}: {e} — {german}" for e in errs]
            single += nmarks == 1
            for s in slots:
                counts[s] += 1
            if slots:
                guessed[guess_slot(slots, german)] += 1
                shared = shared or len(slots) > 1
            if args.list:
                print(f"{wid} #{n} [{'/'.join(slots) or '-'}] {german}")
        source = f" | from {word.source}" if copied else ""
        if word.conj:
            per_slot = guessed if copied else counts
            least = MIN_SLOT_COPIED if copied else args.min_slot
            if not copied and len(data) != args.count:
                problems.append(f"{wid}: {len(data)} sentences (need {args.count})")
            few = [f"{s} {c}" for s, c in per_slot.items() if c < least]
            if few:
                problems.append(f"{wid}: fewer than {least} sentences for slot " + ", ".join(few))
            line = f"{wid}: {len(data)} sentences | " + ", ".join(f"{s} {c}" for s, c in counts.items())
            if shared:
                line += " | by subject: " + ", ".join(f"{s} {c}" for s, c in guessed.items())
        else:
            if single < MIN_SINGLE and " ... " not in word.w:  # a split phrase (vom ... bis) has two marks
                problems.append(f"{wid}: {single} sentences with exactly one mark (need {MIN_SINGLE})")
            line = f"{wid}: {len(data)} sentences, {single} with one mark"
        stats.append(line + source)

    if args.stats:
        print("\n".join(stats))
    for p in problems:
        print(p)
    missing = [wid for wid in words if wid not in files and not words[wid].is_sentence]
    if not args.words and missing:
        print(f"no file yet ({len(missing)}): " + " ".join(missing))
    ncards = f" and {len(cards)} sentence card(s)" if cards else ""
    print(f"checked {nsent} sentences of {len(targets)} word(s){ncards}: {len(problems)} problem(s)")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
