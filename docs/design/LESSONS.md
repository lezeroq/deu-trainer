# Example sentences for the set `artsiom-a1-lessons`

Brief for the sentence writers. The owner (a Russian speaker at A1) learns 53 verbs with all their present
forms; the app drills each form in a sentence with the form missing (`DESIGN.md` 11). You write **50
sentences per verb**. Work in `~/workspace/deu-a1`, Python 3 only, no sub-agents.

## Files

- `data/lessons/artsiom-a1-lessons/words.json`: the verbs (`id` = infinitive), the owner's gloss and the
  present tense by slot (`conj`). Read-only: do not change it, `data/forms.json` or the whitelist.
- You write `data/lessons/artsiom-a1-lessons/examples/<verb id>.json` (for example `examples/aufstehen.json`),
  UTF-8, a list of 50 pairs in the order you want them shown, the simplest and most typical one first:

```json
[
  ["Ich [[bin]] heute sehr müde.", "Я сегодня очень устал."],
  ["[[Bist]] du zu Hause?", "Ты дома?"]
]
```

## Marks

Mark the conjugated present form of the verb, nothing else. The marks joined by a space must be exactly one
slot's form from `conj` (`ich`, `du`, `er`, `wir`, `ihr`); a capital at the start of the sentence is fine.

- Normal verb, one mark: `Wir [[sind]] heute im Kurs.` (slot `wir`), `[[Fährst]] du nach Berlin?` (`du`).
- Separable verb, two marks, the finite part first and the prefix last, as in a main clause:
  `Ich [[stehe]] um sieben Uhr [[auf]].`, `Wann [[kommt]] der Zug [[an]]?`, `Mein Kopf [[tut]] heute [[weh]].`
- The verb occurs once: no second, unmarked form of it (`Er ist alt, ich bin jung.` is wrong for `sein`).
- A form that two slots share (`steht`: er and ihr; `kann`: ich and er; `heißt`: du, er, ihr) counts for both
  in the validator, but write it with the subject you mean and balance the subjects yourself.

## Vocabulary limit (hard requirement of the owner)

Every word must be a form of a word of the built-in A1 lists (`data/forms.json`; adjectives also with the
endings -e -er -es -en -em), a form of one of the 53 verbs, a number (digits or the number words below), or
one of these names. Nothing else; the validator prints every other token. Not in the lists, for example:
`dass` (and you should not write subordinate clauses anyway). Do not ask for words to be added.

Names and places: Anja, Anna, Barbara, Ben, Daniel, Emma, Felix, Jan, Jonas, Julia, Karin, Kim, Laura, Lena,
Lisa, Lukas, Maria, Marie, Markus, Martin, Max, Michael, Nora, Paul, Peter, Sabine, Sarah, Sophie, Stefan,
Susanne, Thomas, Tim, Tom; Jungmann, Kraft, Meyer, Müller, Schmidt, Schulz, Weber; Barcelona, Berlin, Bonn,
Bremen, Dresden, Frankfurt, Hamburg, Hannover, München, Paris, Stockholm, Sydney, Wien; Mexiko, Polen,
Russland.

Number words: null, eins, zwei, drei, vier, fünf, sechs, sieben, acht, neun, zehn, elf, zwölf, zwanzig,
dreißig, vierzig, fünfzig, sechzig, siebzig, achtzig, neunzig, hundert, tausend; digits (`7`, `7.30`, `19:45`).

## Quality bar

- Natural, everyday A1 German a teacher would write on the board; new orthography; correct in every detail
  (case, word order, article). A wrong sentence teaches a mistake.
- Present tense. The verb is in a conjugated present form in **every** sentence: no imperative, no
  infinitive of the verb itself (not `Ich will [[schlafen]].` for `schlafen`), no Perfekt or Präteritum of it,
  no subordinate clause that joins a separable verb (`…, weil ich früh aufstehe`). For `wollen`, `können`,
  `mögen`, `möchten` the infinitive of another verb after the modal is fine: `Ich [[kann]] gut schwimmen.`
- Use the meaning of the owner's gloss: `haben` as "иметь" (not the Perfekt auxiliary), `werden` as
  "становиться" (not the future), `tun` as "делать", `sehen` as "видеть, смотреть".
- About 10 sentences per slot (the validator needs at least 6). Vary the subjects: for `er` also sie, es,
  man, names and nouns (`Der Bus`, `Meine Mutter`); for `wir` also sie (plural), Sie (polite) and plural
  nouns (`Die Kinder`).
- Mix statements, questions (W-questions and yes/no questions) and negations (`nicht`, `kein`).
- 4–8 words is the target (the validator allows 3–10 tokens). Start with a capital letter, end with `.`, `?`
  or `!`.
- Every sentence says something different. No variations that only swap a name, a number or a pronoun, and
  no sentence that another verb already has (the validator checks across all files).
- An accurate, natural Russian translation (Cyrillic, no marks), the one a Russian speaker would actually say.

Some verbs lean to some slots; still write at least 6 per slot, naturally:

- `gefallen` mostly er/wir (`Das Kleid [[gefällt]] mir.`, `Die Schuhe [[gefallen]] mir nicht.`), but also
  `Du [[gefällst]] mir.`, `Ich [[gefalle]] ihm nicht.`, `Ihr [[gefallt]] meiner Mutter.`
- `wehtun` mostly er/wir (`Mein Bein [[tut]] [[weh]].`, `Meine Füße [[tun]] [[weh]].`), but also
  `Ich [[tue]] dir nicht [[weh]].`, `Du [[tust]] mir [[weh]].`, `Ihr [[tut]] mir [[weh]].`

## Checking

```sh
python3 tools/validate_lessons.py aufstehen            # your verb(s); exit code 0 = done
python3 tools/validate_lessons.py aufstehen --stats    # count and sentences per slot (and a guess by subject)
python3 tools/validate_lessons.py aufstehen --list     # every sentence with the slot(s) it counts for
python3 tools/validate_lessons.py                      # all verbs with a file; lists verbs without one
```

Each problem is printed as `verb #n: message — sentence` (n = position in your file). Fix all of them; the
file is finished when the validator prints `0 problem(s)` for your verb. The lead then runs
`python3 tools/build_lessons.py`, which writes `sets/artsiom-a1-lessons.json`.
