# Content: glosses, forms and example sentences

This document describes the content files of the built-in word sets, the rules they follow and how they are made.
[`DESIGN.md`](DESIGN.md), sections 1 to 5, says what the app does with this data.

The input is `data/words.json`, the list of 1,973 words. The content work does not change it. The tools use only
the Python 3 standard library.

The learner is a Russian speaker. Everything the app shows must be correct German in the new orthography. A wrong
sentence teaches a mistake, so correctness matters more than quantity.

## Glosses

`data/glosses.json` has one Russian gloss for every word id: `{ "w0001": "привет", … }`. A gloss is written from
the bare word list (word, part of speech, article, plural) and from the word's own example sentences, which fix its
sense.

- A gloss is short, under 30 characters if possible. It gives the main meaning first and at most two meanings,
  separated by ", ".
- It has no "здесь:" and no grammar essay.
- A word class hint in parentheses tells two words apart: `sein` is "быть", the possessive `sein` is "его (чей?)",
  `Sie` is "Вы (вежл.)", `sie` is "она; они".
- The learner types the German word from its gloss. So synonyms are distinguishable where the German words differ
  in use: `toll`, `super`, `prima` and `klasse` do not all get "отлично". Where two words really mean the same,
  they keep the same gloss, and the app tolerates it.
- A noun's gloss has no article and no plural. For a feminine pair the gloss is the masculine word ("учитель").
- A gloss gives the common sense of the word. For example `an` is "на, у, в (предлог)".

## Forms

`data/forms.json` lists the inflected forms of every word:
`{ "w0012": ["sein", "bin", "bist", "ist", "sind", "seid", "war", "warst", "waren", "wart", "gewesen"], … }`.

It holds every form a sentence of the app may contain, and always the base form. `tools/content_forms.py` writes the
file from `data/words.json` and `data/conj.json`; run it after a change of a noun's plural or a verb's `conj`.

| Word class                      | Forms that are listed                                                                                                                                                                            |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Verbs                           | The infinitive, the six present forms, the imperative forms (du, ihr) and the past participle. `sein`, `haben` and the modal verbs also have the preterite. `möchten` has the `möchte…` forms. `hätte` is a form of `haben` |
| Separable verbs                 | The forms `kaufe … ein` are not needed. The parts are separate items: `kaufe`, `kaufst`, …, `ein`, `eingekauft`, `einzukaufen`                                                                    |
| Nouns                           | Singular, plural, dative plural (`Tagen`), genitive singular (`Tages`, `Tags`), the feminine pair with its plural (`Lehrerin`, `Lehrerinnen`) and n-declension forms (`Kollegen`, `Herrn`)        |
| Adjectives and adverbs          | The base form only. The validator adds the endings `-e -er -es -en -em` itself. Irregular comparatives are listed when used (`besser`, `lieber`, `mehr`, `am besten`)                              |
| Pronouns, articles, determiners | All case and gender forms: `der die das den dem des`, `ein eine einen einem einer eines`, `mein…`, `kein…`, `ich mich mir`, `dieser diese dieses diesen diesem`, `welcher…`                       |
| Phrases                         | The phrase's own tokens need no entry beyond their base form. The verb inside is inflected: `Rad fahren` has `fahre`, `fährst`, `fährt`, `gefahren` …                                             |

## Example sentences

The sentences are in `data/examples/<nnn>.json`, one file per batch of 50 words, numbered in the order of work
(`001.json`, `002.json`, …). Each file has the form `{ "w0007": ["Der [[Tag]] ist schön.", … ], … }`.

### Which words may appear

A sentence uses only words from the list, in any of their forms, names from the whitelist, and numbers. This is a
hard requirement. A word is never added to `forms.json` or to the whitelist to make a sentence pass, unless it
is a form of a list word or a name.

The sentences prefer core and frequent words, because a learner meets the frequent words first.

### What a sentence is like

- It is natural, everyday German of the kind a teacher writes on the board: 3 to 8 words, mostly present tense,
  some Perfekt, questions, imperatives, short dialogue lines.
- The sentences of a word vary the subject, the sentence type and the form of the word. For verbs they use
  different persons. For nouns they use singular and plural and different cases. Adjectives stand before nouns and
  after `sein`.
- Each sentence makes the meaning of the word clearer than the bare word does. There are no filler variations that
  only swap a name.
- The first sentence of a word is the one on the word's first card. It is the simplest and most typical one.
- For function words (`der`, `und`, `in`, `zu` …) the sentence marks the single occurrence it is about. Check 3
  below allows no unmarked form of the same word, so these sentences contain the word once.
- At least 8 of the 20 sentences of a word (4 of the 10) have exactly one mark.

### Quantity and order of work

The words of the default set (`a1-core`) come first, by `rank`, most frequent first, with 20 sentences each. The
other words follow, by `rank`, with 10 sentences each.

If a word cannot get natural sentences from list words alone, as with rare prefixes such as `Ex-` and `-mal`, it
gets as many good ones as possible. Unnatural sentences are never added to fill the number.

## The validator

`python3 tools/validate_examples.py [files…]` checks the sentences. Without arguments it checks every file in
`data/examples/`. It exits with a non-zero code and lists every problem. For every sentence of a word it checks:

1. Every token is allowed. A token is a run of letters, split on spaces and punctuation; hyphenated compounds are
   also tried as a whole. It must be one of:
   - a form in `data/forms.json` of any word (case-insensitive only at the start of the sentence, exact otherwise);
   - an adjective form: a list word of class adjective or adverb plus `-e -er -es -en -em`;
   - a whitelisted proper name;
   - a cardinal number word or digits.

   The validator prints the offending token for anything else.

2. The whitelist is a fixed set in the script: about 40 first names and surnames, a few cities and countries, and
   the cardinal numbers `null` to `zwölf`, the tens, `hundert` and `tausend`. It stays small, so that it does not
   become a back door for vocabulary.
3. There is at least one `[[…]]` mark. Every marked text is a form of this word (from `forms.json`), and no form of
   the word occurs unmarked.
4. The sentence has 2 to 10 tokens. It ends with `.`, `?` or `!` and starts with a capital letter or a digit. A word
   has no duplicate sentences, and no sentence is identical to one of another word except for the mark.
5. A word has at least 5 sentences with exactly one mark, which the gap exercise needs. For separable verbs these
   are sentences with the verb in one piece (`Ich muss heute [[einkaufen]].`, `Ich habe [[eingekauft]].`).

`tools/content_status.py` prints how many words have glosses, forms, and 0, 1 to 9, 10 to 19 and 20 or more
examples, separately for each built-in set.

## How the work goes

- A batch is finished when its file is on disk and passes the validator. The validator runs on every batch file, and
  every reported token is fixed before the next batch starts.
- After every batch there is one line of progress, for example `batch 007 done, 350/938 core`.
- If the work is interrupted, the next run continues from the files on disk. `tools/content_status.py` shows where
  it stands.
- The content work does not touch the app (`src/`, `index.html`, `public/`), the `Makefile`, `data/words.json` or
  `tools/build_*.py`.
- A finished run is reported with the counts of `content_status.py`, the validator result, and a list of the words
  that have fewer sentences than the target, with the reason.
