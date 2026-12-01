#!/usr/bin/env python3
"""Progress of the content work: glosses, forms and example sentences.

Prints, separately for every built-in set (the "set" field of data/words.json), how many words
have a gloss, forms, and 0 / 1-9 / 10-19 / 20+ example sentences. Also lists the batch files and
the first word that still has no example sentences.
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / 'data'


def main():
    words = json.load(open(DATA / 'words.json'))
    try:
        glosses = json.load(open(DATA / 'glosses.json'))
    except FileNotFoundError:
        glosses = {}
    try:
        forms = json.load(open(DATA / 'forms.json'))
    except FileNotFoundError:
        forms = {}
    examples = {}
    files = sorted((DATA / 'examples').glob('*.json'))
    for f in files:
        for wid, sents in json.load(open(f)).items():
            examples.setdefault(wid, []).extend(sents)
    groups = {}
    for w in words:
        groups.setdefault(w['set'], []).append(w)
    for name, ws in groups.items():
        buckets = {'0': 0, '1-9': 0, '10-19': 0, '20+': 0}
        for w in ws:
            n = len(examples.get(w['id'], []))
            key = '0' if n == 0 else '1-9' if n < 10 else '10-19' if n < 20 else '20+'
            buckets[key] += 1
        g = sum(1 for w in ws if glosses.get(w['id']))
        fo = sum(1 for w in ws if forms.get(w['id']))
        total = sum(len(examples.get(w['id'], [])) for w in ws)
        print(f'{name:10s} words {len(ws):5d}  glosses {g:5d}  forms {fo:5d}  sentences {total:6d}')
        print('           examples per word: ' + '  '.join(f'{k}: {v}' for k, v in buckets.items()))
    print(f'example files: {len(files)}' + (f' (last {files[-1].name})' if files else ''))
    order = sorted(words, key=lambda w: (w['set'], w['rank']))
    nxt = next((w for w in order if w['id'] not in examples), None)
    if nxt:
        print(f'next word without examples in working order: {nxt["id"]} {nxt["answer"]} '
              f'(rank {nxt["rank"]}, {nxt["set"]})')


if __name__ == '__main__':
    main()
