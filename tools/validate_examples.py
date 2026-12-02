#!/usr/bin/env python3
"""Validate data/examples/*.json against the vocabulary list (the content gate).

Usage: python3 tools/validate_examples.py [files...]
Without arguments every file in data/examples/ is checked. Exit code 1 if any problem.

Inputs: data/words.json, data/forms.json, data/adjectives.json (ids of words that take
adjective endings -e -er -es -en -em; the validator derives those forms itself), data/conj.json
(present tense of the verbs) and data/translations/*.json.

Checks per sentence (see docs/design/CONTENT.md):
 1. every token is a form of some list word, an adjective form, a whitelisted name/place,
    or a number;
 2. at least one [[mark]]; every mark is a form of this word; no form of the word unmarked;
 3. 2-10 tokens, ends with . ? !, starts with a capital letter or digit;
 4. no duplicate sentence for the word, and no sentence text shared with another word;
 5. per word at least 5 sentences with exactly one mark; for a verb with conj instead at least 6
    sentences per slot whose marks spell that slot's present form (DESIGN 11; a form two slots share
    counts for the slot its subject names);
 6. every sentence has a Russian translation in data/translations/ (Cyrillic, no marks).
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / 'data'

SLOTS = ('ich', 'du', 'er', 'wir', 'ihr')
MIN_SLOT = 6
CYRILLIC = re.compile('[А-Яа-яЁё]')
# subject pronouns next to the verb, for the slot of a form that two slots share
PRONOUN_SLOTS = {'ich': ('ich',), 'du': ('du',), 'er': ('er',), 'es': ('er',), 'man': ('er',),
                 'sie': ('er', 'wir'), 'wir': ('wir',), 'ihr': ('ihr',)}

# Fixed whitelist. Keep it small: it must not become a back door for vocabulary.
NAMES = set('''Anna Ben Nora Karin Thomas Sabine Maria Anja Julia Markus Stefan Lisa Tim Lena Max Peter Paul
Jan Laura Sophie Felix Daniel Michael Tom Marie Lukas Jonas Emma Kim Sarah Martin Susanne Barbara
Weber Müller Schmidt Meyer Kraft Jungmann Schulz
Berlin München Hamburg Wien Frankfurt Dresden Bremen Hannover Paris Bonn Stockholm Barcelona Sydney
Russland Polen Mexiko'''.split())
NUMBERS = set('''null eins zwei drei vier fünf sechs sieben acht neun zehn elf zwölf zwanzig dreißig vierzig
fünfzig sechzig siebzig achtzig neunzig hundert tausend'''.split())

TOKEN_RE = re.compile(r"[^\W_]+(?:'[^\W_]+)?(?:[.,:][0-9]+)*(?:-[^\W_]+)*")
OK_PUNCT = set(' ,.?!:;-„“"()/%€\'')
MARK_RE = re.compile(r'\[\[(.+?)\]\]')
NUM_RE = re.compile(r'^[0-9]+([.,:][0-9]+)*$')


def adj_endings(base):
    """Inflected forms of one adjective form (base, comparative or superlative stem)."""
    if base == 'hoch':
        stem = 'hoh'
    elif base.endswith('el') and len(base) > 3:
        stem = base[:-2] + 'l'
    elif base.endswith(('eue', 'aue')):
        stem = base
    elif base.endswith(('euer', 'auer')):
        stem = base[:-2] + 'r'
    else:
        stem = base
    if base.endswith('e'):
        return {base, base + 'r', base + 's', base + 'n', base + 'm'}
    return {stem + e for e in ('e', 'er', 'es', 'en', 'em')} | {base}


class Vocab:
    def __init__(self):
        self.words = {w['id']: w for w in json.load(open(DATA / 'words.json'))}
        forms = json.load(open(DATA / 'forms.json'))
        adj = set(json.load(open(DATA / 'adjectives.json')))
        self.forms = {}      # id -> set of forms (strings, may contain spaces)
        self.allowed = set()  # single tokens allowed
        for wid, fl in forms.items():
            s = set(fl)
            if wid in adj:
                for f in list(fl):
                    if ' ' not in f:
                        s |= adj_endings(f)
            for f in list(s):
                if ' ' in f and f[0].isupper():
                    s.add(f[0].lower() + f[1:])
            self.forms[wid] = s
            for f in s:
                for t in f.split() + TOKEN_RE.findall(f):
                    self.allowed.add(t)
        self.allowed_lower = {t for t in self.allowed}
        self.allowed_lower |= {t.lower() for t in self.allowed if t[0].isupper() and False}
        self.lowercase_forms = {t for t in self.allowed if t[0].islower()}

    def token_ok(self, tok, first):
        if NUM_RE.match(tok):
            return True
        if tok in self.allowed or tok in NAMES or tok in NUMBERS:
            return True
        if first and tok[0].isupper():
            low = tok[0].lower() + tok[1:]
            if low in self.lowercase_forms or low in NUMBERS:
                return True
        if '-' in tok:
            parts = tok.split('-')
            if all(self.token_ok(p, False) for p in parts if p):
                return True
        return False


def tokens_of(text):
    return TOKEN_RE.findall(text)


SCAN_RE = re.compile(r'\[\[(.+?)\]\]|' + TOKEN_RE.pattern)


def scan(sentence):
    """Items of a sentence: ('m', marked text, start) or ('t', token, start).

    start is True for the first word of the line and of every sentence after . ? !"""
    items = []
    start = True
    pos = 0
    for m in SCAN_RE.finditer(sentence):
        if re.search(r'[.?!]', sentence[pos:m.start()]) and items:
            start = True
        if m.group(1) is not None:
            items.append(('m', m.group(1), start))
        else:
            items.append(('t', m.group(0), start))
        start = False
        pos = m.end()
    return items


def split_marks(sentence):
    """Return (plain text, marked strings with start flags, token stream with marks as None,
    plain tokens with start flags)."""
    items = scan(sentence)
    marks = []
    stream = []
    ptoks = []
    for kind, text, start in items:
        if kind == 'm':
            marks.append((text, start))
            stream.append((None, start))
            for j, t in enumerate(tokens_of(text)):
                ptoks.append((t, start and j == 0))
        else:
            stream.append((text, start))
            ptoks.append((text, start))
    plain = MARK_RE.sub(lambda m: m.group(1), sentence)
    return plain, marks, stream, ptoks


def slots_of(conj, marks):
    """The slots whose present form the marks spell (joined by a space)."""
    if not marks:
        return []
    joined = ' '.join(t.strip() for t, _ in marks)
    cands = {joined, joined[:1].lower() + joined[1:]}
    return [s for s in SLOTS if conj.get(s) in cands]


def guess_slot(slots, sentence):
    """The slot the subject next to the verb points to (for a form that several slots share)."""
    if len(slots) == 1:
        return slots[0]
    toks = []
    first = None
    for kind, text, _ in scan(sentence):
        for t in tokens_of(text):
            if kind == 'm' and first is None:
                first = len(toks)
            toks.append(t.lower())
    if first is not None:
        for i in (first - 1, first + 1):
            if 0 <= i < len(toks):
                for slot in PRONOUN_SLOTS.get(toks[i], ()):
                    if slot in slots:
                        return slot
    return 'er' if 'er' in slots else slots[0]


def load_translations():
    out = {}
    for p in sorted((DATA / 'translations').glob('*.json')):
        for wid, pairs in json.load(open(p)).items():
            out.setdefault(wid, {}).update(pairs)
    return out


def load_examples(paths):
    data = {}
    for p in paths:
        data[p] = json.load(open(p))
    return data


def form_matches(marked, formset, at_start):
    if marked in formset:
        return True
    if at_start and marked[0].isupper():
        return (marked[0].lower() + marked[1:]) in formset
    return False


def unmarked_hits(stream, formset):
    """Forms of the word that occur in the unmarked part of the token stream."""
    hits = []
    single = {f for f in formset if ' ' not in f}
    multi = [f.split() for f in formset if ' ' in f]
    for t, start in stream:
        if t is None:
            continue
        if t in single or (start and t[0].lower() + t[1:] in single):
            hits.append(t)
    toks = [t for t, _ in stream]
    for seq in multi:
        n = len(seq)
        for i in range(len(stream) - n + 1):
            win = toks[i:i + n]
            if None in win:
                continue
            if win == seq or (stream[i][1] and [win[0][0].lower() + win[0][1:]] + win[1:] == seq):
                hits.append(' '.join(win))
    return hits


def main(argv):
    vocab = Vocab()
    exdir = DATA / 'examples'
    all_files = sorted(exdir.glob('*.json'))
    targets = [Path(a).resolve() for a in argv] if argv else all_files
    everything = {p.resolve(): json.load(open(p)) for p in all_files}
    for t in targets:
        if t not in everything:
            everything[t] = json.load(open(t))
    # global index: plain text -> set of word ids
    index = {}
    for p, d in everything.items():
        for wid, sents in d.items():
            for s in sents:
                plain = MARK_RE.sub(lambda m: m.group(1), s)
                index.setdefault(plain, set()).add(wid)
    conj = json.load(open(DATA / 'conj.json'))
    translations = load_translations()
    problems = []
    nsent = 0
    seen_by_word = {}
    checked_words = {}
    for p in targets:
        d = everything[p]
        for wid, sents in d.items():
            where = f'{p.name} {wid}'
            if wid not in vocab.words:
                problems.append(f'{where}: unknown word id')
                continue
            lemma = vocab.words[wid]['answer']
            formset = vocab.forms[wid]
            seen = seen_by_word.setdefault(wid, set())
            checked_words.setdefault(wid, where)
            for s in sents:
                nsent += 1
                if isinstance(s, str):
                    s = s.replace('’', "'")
                ctx = f'{where} ({lemma}): {s}'
                if not isinstance(s, str):
                    problems.append(f'{ctx}: not a string')
                    continue
                if s.count('[[') != s.count(']]') or s.count('[') != 2 * s.count('[[') or s.count(']') != 2 * s.count(']]'):
                    problems.append(f'{ctx}: unbalanced marks')
                    continue
                plain, marks, stream, ptoks = split_marks(s)
                if not marks:
                    problems.append(f'{ctx}: no [[mark]]')
                if not all(c.isalnum() or c in OK_PUNCT for c in plain):
                    problems.append(f'{ctx}: unexpected characters')
                if plain in seen:
                    problems.append(f'{ctx}: duplicate sentence for this word')
                seen.add(plain)
                others = index.get(plain, set()) - {wid}
                if others:
                    problems.append(f'{ctx}: same sentence also used for {sorted(others)}')
                toks = tokens_of(plain)
                if not 2 <= len(toks) <= 10:
                    problems.append(f'{ctx}: {len(toks)} tokens (need 2-10)')
                if plain[-1] not in '.?!':
                    problems.append(f'{ctx}: must end with . ? or !')
                if not (plain[0].isupper() or plain[0].isdigit()):
                    problems.append(f'{ctx}: must start with a capital letter or digit')
                for t, st in ptoks:
                    if not vocab.token_ok(t, st):
                        problems.append(f'{ctx}: TOKEN not in list: {t}')
                # marks are forms of the word
                for text, at_start in marks:
                    if not form_matches(text.strip(), formset, at_start):
                        problems.append(f'{ctx}: mark [[{text}]] is not a form of {lemma}')
                hits = unmarked_hits(stream, formset)
                if hits:
                    problems.append(f'{ctx}: unmarked form of the word: {hits}')
                ru = translations.get(wid, {}).get(s)
                if not isinstance(ru, str) or not CYRILLIC.search(ru) or '[[' in ru:
                    problems.append(f'{ctx}: no Russian translation in data/translations/')
    # per word, over all example files: enough sentences for the gap exercise, or for every slot of a verb
    for wid, where in checked_words.items():
        lemma = vocab.words[wid]['answer']
        c = conj.get(wid)
        single = 0
        per_slot = {k: 0 for k in SLOTS if c and k in c}
        for d in everything.values():
            for s in d.get(wid, []):
                if not isinstance(s, str):
                    continue
                _, marks, _, _ = split_marks(s.replace('’', "'"))
                if len(marks) == 1:
                    single += 1
                sl = slots_of(c, marks) if c else []
                if sl:
                    per_slot[guess_slot(sl, s)] += 1
        if c:
            few = [f'{k} {v}' for k, v in per_slot.items() if v < MIN_SLOT]
            if few:
                problems.append(f'{where} ({lemma}): fewer than {MIN_SLOT} sentences for slot ' + ', '.join(few))
        elif single < 5 and ' ... ' not in lemma:  # a split phrase (vom ... bis) always has two marks
            problems.append(f'{where} ({lemma}): only {single} sentences with exactly one mark (need 5)')
    for pr in problems:
        print(pr)
    print(f'checked {nsent} sentences in {len(targets)} file(s): {len(problems)} problem(s)')
    return 1 if problems else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
