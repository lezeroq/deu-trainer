# The set `pronomen`: personal pronouns in Nominativ, Akkusativ and Dativ

The owner's second set: the nine personal pronouns in three cases, 27 cards. It is an ordinary word set
([`DESIGN.md`](DESIGN.md), section 10), loaded from GitHub like `artsiom-a1-lessons` and offered as a preset. Its
groups are the cases, so a case can be switched off. A card is learned like any word: the Russian gloss is the
prompt, the pronoun the answer, and level 5 shows one of the card's sentences with the pronoun missing.

## Files

- `data/lessons/pronomen/words.json`: the cards below, in this order, with `"mix": true` (the groups spread evenly,
  so the cards come pronoun by pronoun: ich in the three cases, then du …). Its tools-only key
  `"check": {"count": 25, "sentences": 2, "tokens": [6, 16]}` gives the validator this set's rules; the builder
  leaves it out of the set file, as it leaves out `mix`.
- `data/lessons/pronomen/examples/<card id>.json`: the sentences of one card, a list of 25 pairs, German with the
  pronoun marked and the Russian translation.
- `sets/pronomen.json`: built by `python3 tools/build_lessons.py --set pronomen`. The writers do not edit it.

## The cards

All have `"pos": "adj / adv / pronoun / prep / other"`, the value the built-in lists give pronouns.

| Group (`id`, title)                 | Card id         | `w`     | `ru`         |
| ----------------------------------- | --------------- | ------- | ------------ |
| `nominativ` Nominativ / Nominative  | `ich-nom`       | ich     | я            |
|                                     | `du-nom`        | du      | ты           |
|                                     | `er-nom`        | er      | он           |
|                                     | `sie-nom`       | sie     | она          |
|                                     | `es-nom`        | es      | оно          |
|                                     | `wir-nom`       | wir     | мы           |
|                                     | `ihr-nom`       | ihr     | вы           |
|                                     | `sie-pl-nom`    | sie     | они          |
|                                     | `sie-hoefl-nom` | Sie     | Вы (вежл.)   |
| `akkusativ` Akkusativ / Accusative  | `ich-akk`       | mich    | меня         |
|                                     | `du-akk`        | dich    | тебя         |
|                                     | `er-akk`        | ihn     | его (он)     |
|                                     | `sie-akk`       | sie     | её           |
|                                     | `es-akk`        | es      | его (оно)    |
|                                     | `wir-akk`       | uns     | нас          |
|                                     | `ihr-akk`       | euch    | вас          |
|                                     | `sie-pl-akk`    | sie     | их           |
|                                     | `sie-hoefl-akk` | Sie     | Вас (вежл.)  |
| `dativ` Dativ / Dative              | `ich-dat`       | mir     | мне          |
|                                     | `du-dat`        | dir     | тебе         |
|                                     | `er-dat`        | ihm     | ему (он)     |
|                                     | `sie-dat`       | ihr     | ей           |
|                                     | `es-dat`        | ihm     | ему (оно)    |
|                                     | `wir-dat`       | uns     | нам          |
|                                     | `ihr-dat`       | euch    | вам          |
|                                     | `sie-pl-dat`    | ihnen   | им           |
|                                     | `sie-hoefl-dat` | Ihnen   | Вам (вежл.)  |

The set's title is "Местоимения" / "Pronouns". The group titles in Russian are "Nominativ (кто? что?)",
"Akkusativ (кого? что?)" and "Dativ (кому? чему?)".

## What an example is

Two short sentences. The first sets the scene: it makes clear who or what the pronoun stands for. The second has
the pronoun, marked, in the card's case. Someone who reads the first sentence can tell which person it is; the
verb or preposition of the second tells the case.

```json
[
  ["Mein Bruder hat heute Geburtstag. Ich kaufe [[ihm]] ein Buch.", "У моего брата сегодня день рождения. Я покупаю ему книгу."],
  ["Der Kaffee ist kalt. Ich trinke [[ihn]] nicht.", "Кофе холодный. Я его не пью."],
  ["Frau Weber, das ist Ihr Zimmer. Gefällt es [[Ihnen]]?", "Фрау Вебер, это ваша комната. Она Вам нравится?"]
]
```

- **The mark.** Exactly one `[[ ]]` mark per example, around the card's pronoun, in the second sentence. The
  pronoun appears nowhere else in the example, marked or not: the first sentence of `sie-akk` names the woman
  (`Meine Mutter ist krank.`), not `Sie ist krank.`; no `es` of `Es gibt` or `Wie geht es` in an `es` card's example.
- **Who it is.**
  - `ich`, `du`, `wir`, `ihr`: the first sentence makes the speaker or the listener clear, with a subject, a name
    or an address (`Ich habe keinen Stift.`, `Anna, du bist heute müde.`, `Wir sind neu hier.`, `Kinder, ihr seid laut.`).
  - `er`, `sie`, `es`, `sie` (plural): a noun with its article or possessive, or a name. A thing as often as a person.
    A masculine noun for `er` (`der Tisch` → `ihn`), feminine for `sie` (`die Tasche` → `sie`), neuter for `es`
    (`das Auto`, `das Kind`), a plural noun or two names for the plural `sie`.
  - `Sie`: a formal scene: `Herr Müller`, `Frau Schmidt`, a shop, a doctor, a hotel, a stranger in the street.
    Always written `Sie` / `Ihnen`, capital also in the middle of a sentence.
- **The case.** The cards must teach why the case is what it is, so vary what governs it:
  - Nominativ: the subject (`[[Er]] ist Lehrer.`, `Wo wohnt [[ihr]]?`, `Heute kommt [[sie]] nicht.`).
  - Akkusativ: the object of `sehen`, `besuchen`, `fragen`, `anrufen`, `lieben`, `kennen`, `finden`, `brauchen`,
    `verstehen`, `abholen`, `einladen`, `treffen`, `suchen`, `kaufen`, `nehmen`, `haben`, `mögen`…; after `für`,
    `ohne`, `gegen`, `um`, `durch`.
  - Dativ: after `helfen`, `danken`, `gefallen`, `gehören`, `antworten`, `gratulieren`, `schmecken`, `passen`,
    `fehlen`, `wehtun`; the person of `geben`, `schenken`, `zeigen`, `erklären`, `bringen`, `schreiben`, `sagen`,
    `kaufen`, `empfehlen`; after `mit`, `bei`, `von`, `zu`, `nach`, `aus`, `seit`; and set phrases (`Wie geht es
    dir?`, `Es tut mir leid.`, `Mir ist kalt.`).
  - About a third of an Akkusativ or Dativ card's examples have a preposition.
- **Grammar and style.** Natural everyday German at A1 level, correct in every detail. Present tense mostly; a
  modal verb with an infinitive, an imperative (`Hilf [[mir]] bitte!`) or the Perfekt with `haben` now and then.
  Statements, questions and negations mixed. Word order as a native speaker writes it (`Ich gebe es dir.`).
- **Length.** Each sentence ends with `.`, `?` or `!`; the example has 6 to 16 words (the validator counts tokens).
- **Vocabulary.** The hard rule of [`LESSONS.md`](LESSONS.md), "Vocabulary limit": a form of a word of the built-in
  lists, of a word of this set, a number, or a name from that list. The validator prints every other token;
  replace it with an allowed word.
- **All different.** No two examples in the set alike, and no variations that only swap a name or a noun.
- **Russian.** Both sentences, natural, the way a Russian speaker would say them; no marks.

## The validator

`python3 tools/validate_lessons.py --set pronomen [card ids…]` checks every rule a program can: 25 examples per card,
one mark each, in the second of exactly two sentences, the mark is the card's `w` (a capital only at the start of a
sentence, except `Sie` and `Ihnen`, which always have it), no unmarked form of it, 6–16 tokens, the vocabulary, a
Cyrillic translation, no duplicates. It does not check the grammar, the case or the Russian: the proofreader does.
