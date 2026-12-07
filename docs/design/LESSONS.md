# Example sentences for the set `artsiom-a1-lessons`

The set `artsiom-a1-lessons` has the words of the owner's lessons, in groups, one per kind (`verben-1`, `nomen-1`,
`adverbien-1`, `praepositionen-1`, `vergangenheit-1` …). A word comes from one of two sources:

- **Written for the set.** The verbs of `verben-1` without `from` and the new words that the built-in lists do not
  have. The app drills each form of a verb in a sentence with the form missing ([`DESIGN.md`](DESIGN.md), section
  11). Every such verb has 50 sentences. Most of this document is about these sentences.
- **Copied from a built-in set.** A word that the built-in lists already have is copied with everything it has
  there (`pos`, `a`, `pl`, `fem`, `forms`, `conj`, `f` and its sentences with their translations), and only `ru`
  is the owner's. Its `from` names the built-in word (`"from": "a1-core:w0911"`); see "Copied words" below.

This document describes the files, the marks and the rules the sentences follow. The tools use only Python 3.

## Files

- `data/lessons/artsiom-a1-lessons/words.json` has the words, one per line: the `id` is the German word as in `w`
  (the infinitive of a verb), then the group, the owner's gloss and, for a verb, the present tense by slot (`conj`).
  A copied word also has `from`, which only the tools read: `tools/build_lessons.py` leaves it out of the set file.
  This file is not changed for the sentences, and neither are `data/forms.json` and the whitelist.
- `"mix": true` at the top of `words.json` mixes the groups, so new words come from all groups in turn instead of
  group by group. `tools/build_lessons.py` then gives every group the smallest `order` of the groups and writes the
  words spread evenly: a group's words keep their order in `words.json` and are spaced out over the whole list. A
  past card always comes after its verb. `mix` is not written to the set file. Without it, or with `false`, the set
  file has the order of `words.json` and the groups keep their own `order`.
- `data/lessons/artsiom-a1-lessons/incoming/` keeps the owner's word lists as he pasted them, the source of the
  words.
- `data/lessons/artsiom-a1-lessons/examples/<word id>.json` has the sentences of one word, for example
  `examples/aufstehen.json`. It is UTF-8 and holds a list of 50 pairs in the order they are shown, the simplest and
  most typical one first:

```json
[
  ["Ich [[bin]] heute sehr müde.", "Я сегодня очень устал."],
  ["[[Bist]] du zu Hause?", "Ты дома?"]
]
```

## Marks

A sentence marks the conjugated present form of the verb, and nothing else. The marks joined by a space must be
exactly one slot's form from `conj` (`ich`, `du`, `er`, `wir`, `ihr`). A capital at the start of the sentence is
fine.

- A normal verb has one mark: `Wir [[sind]] heute im Kurs.` (slot `wir`), `[[Fährst]] du nach Berlin?` (`du`).
- A separable verb has two marks, the finite part first and the prefix last, as in a main clause:
  `Ich [[stehe]] um sieben Uhr [[auf]].`, `Wann [[kommt]] der Zug [[an]]?`, `Mein Kopf [[tut]] heute [[weh]].`
- The verb occurs once. There is no second, unmarked form of it: `Er ist alt, ich bin jung.` is wrong for `sein`.
- A form that two slots share counts for both in the validator: `steht` is er and ihr, `kann` is ich and er, `heißt`
  is du, er and ihr. The sentence is still written with the subject it means, and the subjects are balanced by hand.

## Vocabulary limit

This is a hard requirement. Every word is one of these:

- a form of a word of the built-in word lists (`data/forms.json`; adjectives also with the endings -e -er -es -en
  -em);
- a form of one of the words of the set (`w`, `pl`, `forms`, the parts of `conj`);
- a number, as digits or as one of the number words below;
- one of the names below.

Nothing else is allowed, and the validator prints every other token. `dass` is an example of a word that is not in
the lists, and sentences have no subordinate clauses anyway. The lists are not extended for a sentence.

Names and places: Anja, Anna, Barbara, Ben, Daniel, Emma, Felix, Jan, Jonas, Julia, Karin, Kim, Laura, Lena, Lisa,
Lukas, Maria, Marie, Markus, Martin, Max, Michael, Nora, Paul, Peter, Sabine, Sarah, Sophie, Stefan, Susanne,
Thomas, Tim, Tom; Jungmann, Kraft, Meyer, Müller, Schmidt, Schulz, Weber; Barcelona, Berlin, Bonn, Bremen,
Dresden, Frankfurt, Hamburg, Hannover, München, Paris, Stockholm, Sydney, Wien; Mexiko, Polen, Russland.

Number words: null, eins, zwei, drei, vier, fünf, sechs, sieben, acht, neun, zehn, elf, zwölf, zwanzig, dreißig,
vierzig, fünfzig, sechzig, siebzig, achtzig, neunzig, hundert, tausend; digits (`7`, `7.30`, `19:45`).

## Quality bar

- The German is natural, everyday German of the kind a teacher writes on the board, in the new orthography and
  correct in every detail: case, word order, article. A wrong sentence teaches a mistake.
- The tense is the present (a past card's sentences: see "Past cards"). The verb is in a conjugated present form in
  every sentence. There is no imperative, no infinitive of the verb itself (not `Ich will [[schlafen]].` for
  `schlafen`), no Perfekt or Präteritum of it, and no subordinate clause that joins a separable verb
  (`…, weil ich früh aufstehe`). For `wollen`, `können`, `mögen` and `möchten`, the infinitive of another verb after
  the modal is fine: `Ich [[kann]] gut schwimmen.`
- The sentence uses the meaning of the owner's gloss: `haben` as "иметь" (not the Perfekt auxiliary), `werden` as
  "становиться" (not the future), `tun` as "делать", `sehen` as "видеть, смотреть".
- Each slot has about 10 sentences. The validator needs at least 6. The subjects vary: for `er` also sie, es, man,
  names and nouns (`Der Bus`, `Meine Mutter`); for `wir` also sie (plural), Sie (polite) and plural nouns
  (`Die Kinder`).
- The sentences mix statements, questions (W-questions and yes/no questions) and negations (`nicht`, `kein`).
- A sentence has 4 to 8 words as the target, and the validator allows 3 to 10 tokens. It starts with a capital
  letter and ends with `.`, `?` or `!`.
- Every sentence says something different. There are no variations that only swap a name, a number or a pronoun,
  and no sentence that another verb already has. The validator checks this across all files.
- The Russian translation is accurate and natural: the one a Russian speaker would actually say. It is in Cyrillic
  and has no marks.

Some verbs lean to some slots, but each slot still gets at least 6 sentences, written naturally:

- `gefallen` mostly has er and wir (`Das Kleid [[gefällt]] mir.`, `Die Schuhe [[gefallen]] mir nicht.`), but also
  `Du [[gefällst]] mir.`, `Ich [[gefalle]] ihm nicht.` and `Ihr [[gefallt]] meiner Mutter.`
- `wehtun` mostly has er and wir (`Mein Bein [[tut]] [[weh]].`, `Meine Füße [[tun]] [[weh]].`), but also
  `Ich [[tue]] dir nicht [[weh]].`, `Du [[tust]] mir [[weh]].` and `Ihr [[tut]] mir [[weh]].`

## Words other than verbs

A word without `conj` that is written for the set (a noun, an adverb, an expression) follows the same rules as a
verb's sentences, with two differences. Every mark is a form of the word (`w`, `pl` or one of `forms`), and the word
does not stand unmarked elsewhere in the sentence (`Das [[Licht]] ist an.`). The word needs at least 5 sentences with
exactly one mark (the gap exercise), not 50.

## Sentence cards

A word with `"pos": "sentence"` is a sentence card ([`DESIGN.md`](DESIGN.md), section 15): `w` is a whole German
sentence, learned as a whole, and `ru` its Russian translation. It has no examples file and no sentences to write.
The validator checks every sentence card, named or not: `w` ends with `.`, `?` or `!`, `ru` has Cyrillic letters,
and the card is not a verb (no `conj`) and not copied (no `from`). `tools/build_lessons.py` writes it without `ex`.
A sentence card's words are not "words of the set" for the vocabulary rule above: a word that only a sentence card
has (`übernachten` in `Ich möchte in meiner Wohnung übernachten.`) is not allowed in a written sentence.

```json
{ "id": "ich-habe-es-eilig", "group": "ausdruecke-1", "w": "Ich habe es eilig.", "ru": "Я спешу.", "pos": "sentence" }
```

## Past cards

A word with `"pos": "past"` is a verb's past card ([`DESIGN.md`](DESIGN.md), section 16): `w` is the Präteritum of
`er` (`kam`), `ru` the past translation, `of` the id of the verb in this set (a verb with `conj`), `pret` the
Präteritum by slot as `conj` has it, `aux` the helper of the Perfekt (`haben` or `sein`), `pp` the Partizip II and
`wrong` the wrong options of levels 1 and 2. The id is the verb's id with `-past` (`kommen-past`).

```json
{ "id": "kommen-past", "group": "vergangenheit-1", "w": "kam", "ru": "пришёл, приехал", "pos": "past", "of": "kommen",
  "pret": { "ich": "kam", "du": "kamst", "er": "kam", "wir": "kamen", "ihr": "kamt" }, "aux": "sein", "pp": "gekommen",
  "wrong": { "pret": ["kommte", "kamm"], "perf": ["hat gekommen", "ist gekommt"] } }
```

Its sentences are in `examples/<id>.json` and follow the rules of the sentences above (vocabulary, quality bar,
3 to 10 tokens, a translation), with these differences:

- **Marks.** A sentence marks either a Präteritum form or a Perfekt form. The marks joined by a space are exactly one
  slot's Präteritum (`Er [[kam]] gestern spät.`, separable `Er [[kam]] um acht [[an]].`) or one slot's Perfekt: the
  present of `aux` and the participle, two marks (`Ich [[bin]] gestern [[gekommen]].`, `[[Hast]] du das
  [[gemacht]]?`). A capital at the start of the sentence is fine. No Präteritum form and no participle of the verb
  stands unmarked.
- **Tense.** The sentence is in the tense it marks. Präteritum sentences are told or written (a story, a report,
  yesterday's events) where that is natural; for `sein` (and `haben`) the Präteritum is everyday speech and fine
  anywhere. A Perfekt sentence is everyday speech.
- **Count.** About 24 sentences: 12 Präteritum and 12 Perfekt, the persons balanced in both. The validator needs at
  least 10 of each, and at least one of each tense for every person (a form two persons share, `kam`, counts for
  both).
- **Vocabulary.** The card's own forms (its Präteritum, its Perfekt, the participle) are allowed in its sentences, in
  addition to the words of the vocabulary limit. Other words' sentences may not use them.

The validator also checks the card: `of` names a verb with `conj` of the set, `aux` is `haben` or `sein`, `pret` has
`er`, `pp` is there, and there is no `from`. The app's set check (`tools/build_lessons.py` runs it) refuses a card
whose `wrong` holds a right form.

## Copied words

A copied word keeps the sentences and translations of the built-in set unchanged, in the order the app ships them.
They are not held to the rules above: they pass the rules of the built-in sentences
([`CONTENT.md`](CONTENT.md), `tools/validate_examples.py`) with the built-in word named by `from`. Every token is a
form of a word of the built-in lists; 2 to 10 tokens; every mark is a form of that word and none stands unmarked; a
Russian translation; a verb has at least 6 sentences for each slot, counted by the subject, and any other word at
least 5 sentences with exactly one mark. A copied sentence may be the same as a sentence of a word written for the
set (`Ich helfe dir [[gern]].` under `gern`, `Ich [[helfe]] dir gern.` under `helfen`): one asks for the adverb,
the other for the verb, and neither is changed for it. Inside each source no sentence is under two words.

The validator checks that `from` names a word of `data/words.json` (`<set id>:<word id>`) whose word is `w`.

## Checking

```sh
python3 tools/validate_lessons.py aufstehen            # your word(s); exit code 0 = done
python3 tools/validate_lessons.py aufstehen --stats    # count and sentences per slot (and a guess by subject)
python3 tools/validate_lessons.py aufstehen --list     # every sentence with the slot(s) it counts for
python3 tools/validate_lessons.py                      # all words with a file; lists words without one
```

Each problem is printed as `word #n: message — sentence`, where n is the position in the file. A word is finished
when the validator prints `0 problem(s)` for it. `python3 tools/build_lessons.py` then writes
`sets/artsiom-a1-lessons.json`.
