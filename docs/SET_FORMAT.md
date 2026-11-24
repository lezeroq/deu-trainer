# Word set file

A word set is one JSON file. Add it in the app under Settings → Sets, from a file or from a link (for
example a file in a GitHub repository; paste the normal `github.com/.../blob/...` address). A set from a
link can be resynced later; progress is kept.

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
| `id`               | yes      | Name of the set: lower-case letters, digits and `-`, up to 40 characters. **Never change it**: progress is stored under it |
| `title`            | yes      | Text, or `{ "ru": …, "en": … }`                                                                            |
| `groups`           | no       | Subgroups. Without it the set is one group                                                                 |
| `groups[].id`      | yes      | Like the set id; unique in the set                                                                         |
| `groups[].title`   | no       | Shown in the app; default is the id                                                                        |
| `groups[].order`   | no       | A number, default 100. Lower is learned first, across all sets. Equal numbers are mixed                    |
| `words[].w`        | yes      | The German word as it must be typed, without article                                                       |
| `words[].ru`       | yes      | Short translation                                                                                          |
| `words[].id`       | no       | Default: `w`. Unique in the set. **Never change it**: progress of the word is stored under `set id:word id` |
| `words[].group`    | no       | A group id; default the first group                                                                        |
| `words[].pos`      | no       | `noun`, `verb`, `adjective`, `phrase`, `other` …; nouns get the article question                           |
| `words[].a`        | no       | Articles of a noun: `["der"]`, `["der", "die"]`                                                            |
| `words[].pl`       | no       | Plural                                                                                                     |
| `words[].fem`      | no       | Feminine form, for example `"die Lehrerin, -nen"`                                                          |
| `words[].forms`    | no       | Other forms of the word (`bin`, `bist` …): a typed form of the right word is "right word, wrong form"      |
| `words[].ex`       | no       | Examples: `["German with the [[word]] marked", "translation"]`; the translation is optional                |

The order of `words` is the learning order inside a group.

## Changing a set later

- Add words, or a new group with new words: after a resync they appear, switched on.
- Fix a translation or an example: just change it.
- Remove a word: it disappears from the app; its progress is kept in case it comes back.
- Do not rename ids. A renamed word is a new word.

The bundled sets of the app (`dist/deutsch-a1/data/sets/*.json` after `make`) are examples of complete files.
