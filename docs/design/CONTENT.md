# Content: glosses, forms and example sentences

Brief for the content agent. Read `DESIGN.md` sections 1–5 first for what the app does with this data.
Input: `data/words.json` (1,971 words, read-only). Work in the repo root `~/workspace/deu-a1`. Python 3 with
the standard library only. Do the writing yourself, do not start sub-agents.

The learner is a Russian speaker at level A1. Everything the app shows must be correct German with the new
orthography; a wrong sentence teaches a mistake, so correctness matters more than quantity.

## Deliverables, in this order

### 1. `data/glosses.json`: one Russian gloss per word

`{ "w0001": "привет", … }` for all 1,971 ids. The raw `ru` values come from a source list and are noisy.

- Short (aim for under 30 characters), the main A1 meaning first, at most two meanings separated by ", ".
- No "здесь:", no grammar essays. A word class hint in parentheses where it tells two words apart:
  `sein` → "быть", the possessive `sein` → "его (чей?)", `Sie` → "Вы (вежл.)", `sie` → "она; они".
- The user will have to type the German word from this gloss, so make synonyms distinguishable where the source list
  gives a basis for it (`toll`, `super`, `prima`, `klasse` should not all be "отлично"); where they really are the same,
  keep the same gloss, the app tolerates it.
- For nouns no article and no plural in the gloss. Feminine pairs: gloss the masculine ("учитель").
- Check the meaning against the other raw glosses and the source examples; fix obviously wrong raw glosses (for example
  `an` is "на, у, в (предлог)", not "в (кассе)").

### 2. `data/forms.json`: inflected forms of every word

`{ "w0012": ["sein", "bin", "bist", "ist", "sind", "seid", "war", "warst", "waren", "wart", "gewesen"], … }`

All forms an A1 sentence may contain, always including the base form:

- Verbs: infinitive, the six present forms, imperative forms (du, ihr), past participle, and for `sein`,
  `haben` and the modal verbs the preterite; `möchte…` forms for `möchten`; `hätte` is in the list as a form
  of `haben`. Separable verbs: also the split parts as separate items in the form `kaufe … ein` is not needed;
  list `kaufe`, `kaufst`, …, `ein`, `eingekauft`, `einzukaufen`.
- Nouns: singular, plural, dative plural (`Tagen`), genitive singular (`Tages`, `Tags`), the feminine pair
  with its plural (`Lehrerin`, `Lehrerinnen`), n-declension forms (`Kollegen`, `Herrn`).
- Adjectives and adverbs: base form only; the validator adds the endings `-e -er -es -en -em` itself.
  List irregular comparatives if you use them (`besser`, `lieber`, `mehr`, `am besten`).
- Pronouns, articles, determiners: all case and gender forms (`der die das den dem des`, `ein eine einen
  einem einer eines`, `mein…`, `kein…`, `ich mich mir`, `dieser diese dieses diesen diesem`, `welcher…`).
- Phrases: the phrase's own tokens need no entry beyond their base form; inflect the verb inside
  (`Rad fahren` → `fahre`, `fährst`, `fährt`, `gefahren` …).

### 3. `tools/validate_examples.py`: the gate

Usage: `python3 tools/validate_examples.py [files…]`; without arguments it checks every file in
`data/examples/`. It exits non-zero and lists every problem. Checks for each sentence of a word:

1. Every token (letters, split on spaces and punctuation, hyphenated compounds also tried as a whole) is one
   of: a form in `data/forms.json` of any word (case-insensitive only at the start of the sentence, exact
   otherwise); an adjective form (a list word of class adjective/adverb plus `-e -er -es -en -em`);
   a whitelisted proper name; a cardinal number word or digits.
   Print the offending token for anything else.
2. The whitelist is a fixed set in the script: about 40 first names and surnames, the cities and countries named in the
   source list's examples, and the cardinal numbers `null` to `zwölf`, the tens, `hundert`, `tausend`. Keep it small; it
   must not become a back door for vocabulary.
3. There is at least one `[[…]]` mark, every marked text is a form of this word (from `forms.json`), and no
   form of the word occurs unmarked.
4. Length 2–10 tokens; ends with `.`, `?` or `!`; starts with a capital letter or digit; no duplicate
   sentences for the same word; no sentence identical to one of another word except for the mark.
5. Per word: at least 5 sentences with exactly one mark (needed for the gap exercise); for separable verbs
   those are sentences with the verb in one piece (`Ich muss heute [[einkaufen]].`, `Ich habe
   [[eingekauft]].`).

Also write `tools/content_status.py`: prints how many words have glosses, forms, and 0 / 1–9 / 10–19 / 20+
examples, separately for important and other words.

### 4. `data/examples/<nnn>.json`: the sentences

One file per batch of 50 words, numbered in order of work (`001.json`, `002.json`, …), each
`{ "w0007": ["Der [[Tag]] ist schön.", … ], … }`.

- Order of work: important words by `rank` (most frequent first), 20 sentences each; after all 876 are done,
  the other words by `rank`, 10 sentences each.
- Only words from the list (any of their forms), names from the whitelist and numbers. This is the owner's
  hard requirement; run the validator on every batch file and fix every reported token before starting the
  next batch. Never add a word to `forms.json` or the whitelist to make a sentence pass unless it truly is a
  form of a list word or a name.
- Prefer important and frequent words in the sentences; a learner meets the frequent words first.
- Natural, everyday A1 German a teacher would write on the board: 3–8 words, present tense mostly, some
  Perfekt, questions, imperatives, short dialogue lines. Vary the subject, the sentence type and the form of
  the word (for verbs: different persons; for nouns: singular and plural, different cases; adjectives before
  nouns and after `sein`).
- Each sentence must make the meaning of the word clearer than the bare word does. No filler variations that
  only swap a name.
- The first sentence of each word is the one shown on the word's first card: make it the simplest and most
  typical one.
- For function words (`der`, `und`, `in`, `zu` …) mark the single occurrence that the sentence is about;
  check 3 says no unmarked form of the same word, so write sentences in which it occurs once.
- At least 8 of the 20 (4 of the 10) with exactly one mark.

## Working rules

- Checkpoint after every batch: the batch file is on disk and passes the validator. Then print one line of
  progress (`batch 007 done, 350/876 important`). If you are stopped, the next run continues from the files
  on disk: `tools/content_status.py` shows where.
- Do not touch `app/`, `Makefile`, `data/words.json`, `tools/build_*.py`.
- If a word cannot get natural sentences from list words alone (rare prefixes such as `Ex-`, `-mal`),
  write as many good ones as possible and move on; never pad with unnatural ones.
- Final report: counts from `content_status.py`, validator result, and a list of words with fewer sentences
  than the target and why.
