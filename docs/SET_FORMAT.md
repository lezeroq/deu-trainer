# Word set file

A word set is one JSON file. You add it in the app under Settings → Word sets → Sets and groups → Add a set, from a
file or from a link. A link can point to a file in a GitHub repository: paste the normal `github.com/.../blob/...`
address. A set added from a link can be resynced later, and your progress is kept.

## Smallest file

```json
{
  "format": 1,
  "id": "kurs-woche-01",
  "title": "Kurs, Woche 1",
  "words": [
    { "w": "Wohnung", "ru": "квартира" },
    { "w": "mieten", "ru": "снимать (жильё)" }
  ]
}
```

## Full file

```json
{
  "format": 1,
  "id": "kurs-herbst",
  "title": { "ru": "Курс: осень", "en": "Course: autumn" },
  "groups": [
    { "id": "woche-01", "title": "Woche 1: Wohnen", "order": 1 },
    { "id": "woche-02", "title": "Woche 2: Arbeit", "order": 2 }
  ],
  "words": [
    {
      "id": "wohnung",
      "group": "woche-01",
      "w": "Wohnung",
      "ru": "квартира",
      "pos": "noun",
      "a": ["die"],
      "pl": "Wohnungen",
      "forms": ["Wohnung", "Wohnungen"],
      "ex": [["Die [[Wohnung]] ist groß.", "Квартира большая."], ["Ich suche eine [[Wohnung]]."]]
    }
  ]
}
```

## Fields

| Field              | Required | Meaning                                                                                                    |
| ------------------ | -------- | ---------------------------------------------------------------------------------------------------------- |
| `format`           | yes      | `1`                                                                                                        |
| `id`               | yes      | Name of the set: lower-case letters, digits and `-`, up to 40 characters. Never change it: progress is stored under it |
| `title`            | yes      | Text, or `{ "ru": …, "en": … }`                                                                            |
| `groups`           | no       | Subgroups. Without it the set is one group                                                                 |
| `groups[].id`      | yes      | Like the set id; unique in the set                                                                         |
| `groups[].title`   | no       | Shown in the app; default is the id                                                                        |
| `groups[].order`   | no       | A number, default 100. Lower is learned first, across all sets. Equal numbers are mixed                    |
| `words[].w`        | yes      | The German word as it must be typed, without article                                                       |
| `words[].ru`       | yes      | Short translation                                                                                          |
| `words[].id`       | no       | Default: `w`. Unique in the set. Never change it: progress of the word is stored under `set id:word id` |
| `words[].group`    | no       | A group id; default the first group                                                                        |
| `words[].pos`      | no       | `noun`, `verb`, `adjective`, `phrase`, `other` …; nouns get the article question; `sentence`: a sentence card, `past`: a past card (below) |
| `words[].a`        | no       | Articles of a noun: `["der"]`, `["der", "die"]`                                                            |
| `words[].pl`       | no       | Plural                                                                                                     |
| `words[].fem`      | no       | Feminine form, for example `"die Lehrerin, -nen"`                                                          |
| `words[].forms`    | no       | Other forms of the word (`bin`, `bist` …): a typed form of the right word is "right word, wrong form"      |
| `words[].ex`       | no       | Examples: `["German with the [[word]] marked", "translation"]`; the translation is optional                |
| `words[].f`        | no       | Frequency from 0 to 1, shown as a bar in the word list                                                     |
| `words[].conj`     | no       | Present tense by person (see below): the word becomes a verb with forms, with exercises on its forms       |
| `words[].of`       | past card | The `id` of the verb's present card in the same set (see "Past cards")                                    |
| `words[].pret`     | past card | Präteritum by person, as `conj`                                                                           |
| `words[].aux`      | past card | The helper of the Perfekt: `haben` or `sein`                                                              |
| `words[].pp`       | past card | Partizip II                                                                                               |
| `words[].wrong`    | past card | Wrong options: `{ "pret": [...], "perf": [...] }`                                                         |

The order of `words` is the learning order inside a group.

## Verbs with forms

A word with `conj` is a verb with forms, and it gets a longer path:

1. The card shows the table of its forms.
2. Exercises on the forms that differ from the regular pattern: you choose each one, then type each one. A regular
   verb has none.
3. The form typed into an example sentence. One right answer learns the word.

Its reviews bring one sentence each, a different person every time.

```json
{
  "w": "aufstehen",
  "ru": "вставать",
  "pos": "verb",
  "conj": { "ich": "stehe auf", "du": "stehst auf", "er": "steht auf", "wir": "stehen auf", "ihr": "steht auf" },
  "ex": [["Ich [[stehe]] um sieben Uhr [[auf]].", "Я встаю в семь часов."], ["Wann [[stehst]] du [[auf]]?"]]
}
```

The rules for `conj` and for its examples:

- The persons are `ich`, `du`, `er`, `wir` and `ihr`. The app shows `er` as er/sie/es, and `wir` as wir / sie / Sie
  because the form is the same.
- A verb needs at least two persons, each a text. Any other key is an error.
- A separable verb's form is written as in a main clause, with the prefix after a space: `stehe auf`.
- In an example, mark the form. Use one mark for a normal verb (`Ich [[bin]] müde.`) and two for a separable verb
  (`Ich [[stehe]] früh [[auf]].`). The marks joined by a space must be one of the forms in `conj`, in any case. This
  is how the app knows which person a sentence asks for.
- An example whose marks are not a form is allowed, but it is only shown and never asked. An infinitive after a
  modal verb is such a case: `Ich will früh [[aufstehen]].` The check tool warns about these examples, so a typo in
  a mark does not go unnoticed.
- `forms` still lists everything a typed answer may be mistaken for.
- `pos` does not matter here. A word with `conj` is a verb with forms, and a word without it is not.

## Sentence cards

A word with `"pos": "sentence"` is a whole sentence to learn by heart. `w` is the German sentence with its
punctuation, `ru` its translation. Give it an `id`: progress is stored under it. `a`, `pl`, `fem`, `forms`, `conj`
and `ex` are ignored for it.

```json
{ "id": "ich-habe-es-eilig", "group": "ausdruecke-1", "w": "Ich habe es eilig.", "ru": "Я спешу.", "pos": "sentence" }
```

It has the six levels of a word: the card, the right translation among others, the words put in order, one or two
words typed into the sentence, the sentence typed with only the first letter of each word given, and the whole
sentence typed from the translation, which is also what every review asks. Case, punctuation, `ae`/`oe`/`ue`/`ss`
and a typo or two in a word (one in a word of up to 5 letters) are forgiven.

## Past cards

A word with `"pos": "past"` is the past of a verb of the same set: its Präteritum with the table by person, and its
Perfekt. It is learned on its own path, after the present card. Give it an `id`: progress is stored under it.

```json
{
  "id": "kommen-past",
  "group": "vergangenheit-1",
  "w": "kam",
  "ru": "пришёл, приехал",
  "pos": "past",
  "of": "kommen",
  "pret": { "ich": "kam", "du": "kamst", "er": "kam", "wir": "kamen", "ihr": "kamt" },
  "aux": "sein",
  "pp": "gekommen",
  "wrong": { "pret": ["kommte", "kamm"], "perf": ["hat gekommen", "ist gekommt"] },
  "ex": [
    ["Er [[kam]] gestern spät nach Hause.", "Он вчера поздно пришёл домой."],
    ["Wir [[sind]] mit dem Zug [[gekommen]].", "Мы приехали на поезде."]
  ]
}
```

- `w` is the Präteritum of `er`, `ru` the past translation.
- `of` is the `id` of the verb's present card in the same set, a word with `conj`. The check refuses a past card
  whose `of` is missing or names anything else.
- `pret` follows the rules of `conj`: the persons `ich`, `du`, `er`, `wir`, `ihr`, at least two of them, `er` among
  them and equal to `w`. A separable verb's form is written as in a main clause: `kam an`.
- `aux` is `haben` or `sein`, `pp` the Partizip II. The app makes the Perfekt of each person from them (`ich bin
  gekommen`, `er ist gekommen`); it is not written in the file.
- `wrong` holds the wrong options of the first two levels, written by hand: at least one for `pret` (an `er` form)
  and one for `perf` (helper of `er` plus participle). None may be a right form of any person.
- In an example, mark either a Präteritum form (one mark, two for a separable verb: `Er [[kam]] um acht [[an]].`) or
  a Perfekt (two marks, the helper and the participle: `Ich [[habe]] das [[gemacht]].`). The marks joined by a space
  must be one person's Präteritum or Perfekt, in any case. An example whose marks are not is only shown; the check
  tool warns about it.
- `a`, `pl`, `fem`, `forms` and `conj` are ignored for a past card.

The Präteritum of a person is regular when it follows from the `er` form: `machte` gives `machtest`, `machten`,
`machtet`; `kam` gives `kamst`, `kamen`, `kamt` (`hießest` or `hießt` after s, ß, z; `fandet` after t, d). A person
that differs gets exercises of its own, as the irregular forms of a verb do.

## Changing a set later

- Add words, or a new group with new words: after a resync they appear, switched on.
- Fix a translation or an example: change it.
- Remove a word: it disappears from the app; its progress is kept in case it comes back.
- Do not rename ids. A renamed word is a new word.

## Checking a file

The app checks a file before it loads anything from it. It says which word and which field is wrong, and a file
with a problem changes nothing. The limits are 5 MB and 20,000 words. Unknown fields are ignored.

`node --import ./tools/ts-register.mjs tools/check_sets.mjs <file.json>` (in the repository, after `make setup`)
runs the same check on your computer and also prints warnings: unknown fields, and examples of a verb with forms
or of a past card whose marks spell none of its forms.

## Your own sets next to the app

`make` copies the files in the repository directory `sets/` to `dist/deu-trainer/sets/`, so they are served next to
the app. Add one under Settings → Word sets → Sets and groups → Add a set → From a link, with the address
`sets/<file>.json`. After you change the file, run `make` and press "Resync from the link" in the app.
`make check-sets` checks all the files.

The built-in sets (`dist/deu-trainer/data/sets/*.json` after `make`) are examples of complete files.
