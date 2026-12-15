"""Unit tests for tools/validate_lessons.py: the words a written sentence may use, a past card's sentences, a set's own
rules (`check`, the set pronomen) and --set.

Usage: python3 tools/test_validate_lessons.py   (part of `make test`)
"""

import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import validate_lessons
from validate_lessons import (
    LESSONS_ROOT,
    MIN_TENSE,
    Checker,
    SetRules,
    Word,
    check_word,
    load_set,
    main,
    past_card_problems,
    rules_of,
)

KOMMEN = {
    "id": "kommen",
    "group": "verben-1",
    "w": "kommen",
    "ru": "приходить / приезжать",
    "pos": "verb",
    "conj": {"ich": "komme", "du": "kommst", "er": "kommt", "wir": "kommen", "ihr": "kommt"},
}
KOMMEN_PAST = {
    "id": "kommen-past",
    "group": "vergangenheit-1",
    "w": "kam",
    "ru": "пришёл, приехал",
    "pos": "past",
    "of": "kommen",
    "pret": {"ich": "kam", "du": "kamst", "er": "kam", "wir": "kamen", "ihr": "kamt"},
    "aux": "sein",
    "pp": "gekommen",
    "wrong": {"pret": ["kommte"], "perf": ["hat gekommen"]},
}
# ten Präteritum and ten Perfekt sentences of kommen, every person in both tenses
GOOD = [
    ["Ich [[kam]] gestern spät nach Hause.", "Я вчера поздно пришёл домой."],
    ["Du [[kamst]] immer zu spät.", "Ты всегда приходил слишком поздно."],
    ["Er [[kam]] mit dem Zug.", "Он приехал на поезде."],
    ["Wir [[kamen]] um acht Uhr.", "Мы пришли в восемь часов."],
    ["Ihr [[kamt]] nicht zur Party.", "Вы не пришли на вечеринку."],
    ["Am Montag [[kam]] der Brief.", "В понедельник пришло письмо."],
    ["Wann [[kamst]] du nach Berlin?", "Когда ты приехал в Берлин?"],
    ["Die Kinder [[kamen]] müde aus der Schule.", "Дети пришли из школы усталые."],
    ["[[Kamt]] ihr mit dem Auto?", "Вы приехали на машине?"],
    ["Meine Mutter [[kam]] aus Polen.", "Моя мама была родом из Польши."],
    ["Ich [[bin]] heute früh [[gekommen]].", "Я сегодня пришёл рано."],
    ["[[Bist]] du gestern [[gekommen]]?", "Ты вчера приходил?"],
    ["Sie [[ist]] nicht [[gekommen]].", "Она не пришла."],
    ["Wir [[sind]] mit dem Bus [[gekommen]].", "Мы приехали на автобусе."],
    ["Ihr [[seid]] zu spät [[gekommen]].", "Вы пришли слишком поздно."],
    ["Der Arzt [[ist]] schnell [[gekommen]].", "Врач пришёл быстро."],
    ["Warum [[bist]] du nicht [[gekommen]]?", "Почему ты не пришёл?"],
    ["Meine Freunde [[sind]] am Abend [[gekommen]].", "Мои друзья пришли вечером."],
    ["[[Seid]] ihr mit dem Zug [[gekommen]]?", "Вы приехали на поезде?"],
    ["Der Bus [[ist]] heute pünktlich [[gekommen]].", "Автобус сегодня пришёл вовремя."],
]


def checker() -> Checker:
    return Checker({"kommen": Word(KOMMEN), "kommen-past": Word(KOMMEN_PAST)})


class OwnWords(unittest.TestCase):
    def test_a_sentence_card_does_not_widen_the_vocabulary(self) -> None:
        words = {
            "zimmerchen": Word({"id": "zimmerchen", "w": "Zimmerchen", "ru": "комнатка", "pos": "noun"}),
            "card": Word(
                {
                    "id": "card",
                    "w": "Ich möchte im Zimmerchen übernachten.",
                    "ru": "Я хочу переночевать в комнатке.",
                    "pos": "sentence",
                }
            ),
        }
        checker = Checker(words)
        self.assertTrue(checker.token_ok("Zimmerchen", False), "a word of the set")
        self.assertFalse(checker.token_ok("übernachten", False), "a word only the sentence card has")


class PastCard(unittest.TestCase):
    def test_a_good_card(self) -> None:
        c = checker()
        word = c.words["kommen-past"]
        self.assertEqual(word.perf["du"], "bist gekommen")
        for entry in GOOD:
            problems, slots, _, german = c.sentence(word, entry)
            self.assertEqual(problems, [], german)
            self.assertTrue(slots, german)
        problems, line = check_word(c, word, GOOD)
        self.assertEqual(problems, [])
        self.assertIn("Präteritum 10, Perfekt 10", line)
        self.assertEqual(past_card_problems(word, c.words), [])

    def test_the_marks_of_a_sentence(self) -> None:
        c = checker()
        word = c.words["kommen-past"]

        def problems(german: str) -> list[str]:
            return c.sentence(word, [german, "Перевод."])[0]

        self.assertEqual(c.sentence(word, ["[[Bist]] du gestern [[gekommen]]?", "Ты пришёл?"])[1], ["perf du"])
        self.assertEqual(c.sentence(word, ["Er [[kam]] spät.", "Он пришёл поздно."])[1], ["pret ich", "pret er"])
        self.assertTrue(any("not one Präteritum or Perfekt form" in p for p in problems("Er [[hat]] [[gekommen]].")))
        self.assertTrue(any("not one Präteritum or Perfekt form" in p for p in problems("Er [[kommt]] heute.")))
        self.assertTrue(any("not one Präteritum or Perfekt form" in p for p in problems("Er [[ist]] gekommen.")))
        self.assertTrue(any("unmarked form" in p for p in problems("Er [[kam]] und ist gekommen.")))
        self.assertTrue(any("unmarked form" in p for p in problems("Ich [[kam]], du kamst.")))

    def test_the_card_may_use_its_own_forms_and_others_may_not(self) -> None:
        c = checker()
        self.assertFalse(c.token_ok("kamst", False), "a past form is no word of the set for the other words")
        self.assertTrue(c.token_ok("kamst", False, c.words["kommen-past"].tokens()))

    def test_every_tense_and_person_needs_a_sentence(self) -> None:
        c = checker()
        word = c.words["kommen-past"]
        # no Perfekt of ihr: the totals pass, the missing person does not
        no_ihr = [e for e in GOOD if "eid]]" not in e[0]]
        no_ihr += [
            ["Er [[ist]] gestern [[gekommen]].", "Он пришёл вчера."],
            ["Du [[bist]] zu früh [[gekommen]].", "Ты пришёл слишком рано."],
        ]
        problems, _ = check_word(c, word, no_ihr)
        self.assertEqual(problems, ["kommen-past: no sentence for perf ihr"])
        # a form two persons share counts for both: "Ich kam" alone covers ich and er
        kam = {"Ich [[kam]] gestern spät nach Hause.", "Er [[kam]] mit dem Zug."}
        kam |= {"Am Montag [[kam]] der Brief.", "Meine Mutter [[kam]] aus Polen."}
        only_ich = [e for e in GOOD if e[0] not in kam or e[0].startswith("Ich")]
        only_ich += [
            ["Du [[kamst]] spät.", "Ты пришёл поздно."],
            ["Wir [[kamen]] spät.", "Мы пришли поздно."],
            ["Ihr [[kamt]] spät.", "Вы пришли поздно."],
        ]
        problems, _ = check_word(c, word, only_ich)
        self.assertEqual(problems, [])

    def test_a_bad_card(self) -> None:
        c = checker()
        word = c.words["kommen-past"]
        few = GOOD[: MIN_TENSE - 1] + GOOD[10:]
        problems, _ = check_word(c, word, few)
        self.assertEqual(problems, [f"kommen-past: {MIN_TENSE - 1} Präteritum sentences (need {MIN_TENSE})"])
        bad = [["Er [[kam]] gestern.", ""], ["er [[kam]] gestern", "Он пришёл."]]
        problems, _ = check_word(c, word, GOOD + bad)
        self.assertTrue(any(p.startswith("kommen-past #21: no Russian translation") for p in problems), problems)
        self.assertTrue(any("must start with a capital" in p for p in problems), problems)
        self.assertTrue(any("must end with" in p for p in problems), problems)
        # the card itself: `of` names a verb with conj, written for the set
        broken = Word({**KOMMEN_PAST, "of": "gehen", "from": "a1-core:w0001"})
        self.assertEqual(
            past_card_problems(broken, c.words),
            [
                "kommen-past: of 'gehen' is no verb with conj of the set",
                "kommen-past: a past card is written for the set: no from",
            ],
        )
        no_helper = Word({**KOMMEN_PAST, "aux": "werden"})
        self.assertEqual(past_card_problems(no_helper, c.words), ["kommen-past: aux must be haben or sein"])


PRONOUN = "adj / adv / pronoun / prep / other"
RULES = SetRules(count=25, sentences=2, tokens=(6, 16))


def pronoun(wid: str, w: str) -> dict:
    return {"id": wid, "group": "g", "w": w, "ru": "местоимение", "pos": PRONOUN}


# cards of PRONOUNS.md, three of them spelled sie
CARDS = [
    pronoun("sie-nom", "sie"),
    pronoun("sie-pl-nom", "sie"),
    pronoun("sie-akk", "sie"),
    pronoun("es-akk", "es"),
    pronoun("er-akk", "ihn"),
    pronoun("er-dat", "ihm"),
    pronoun("sie-hoefl-dat", "Ihnen"),
    pronoun("sie-pl-dat", "ihnen"),
    {"id": "licht", "group": "g", "w": "Licht", "ru": "свет", "pos": "noun"},
]


def pronoun_checker(rules: SetRules | None = RULES) -> Checker:
    return Checker({c["id"]: Word(c) for c in CARDS} | {"kommen": Word(KOMMEN)}, rules)


def example(n: int) -> list[str]:
    """The n-th of 25 different good examples of er-dat."""
    return [
        f"Mein Bruder hat heute Geburtstag. Ich kaufe [[ihm]] {n} Bücher.",
        "У брата день рождения. Я куплю ему книги.",
    ]


class SetRulesOfCheck(unittest.TestCase):
    def test_the_key(self) -> None:
        self.assertEqual(rules_of({"count": 25, "sentences": 2, "tokens": [6, 16]}), (RULES, ""))
        self.assertEqual(rules_of(None), (None, ""), "no key: the set keeps the rules of LESSONS.md")
        for bad in (
            {"count": 25, "sentences": 2},
            {"count": 25, "sentences": 2, "tokens": [6, 16], "marks": 1},
            {"count": 0, "sentences": 2, "tokens": [6, 16]},
            {"count": True, "sentences": 2, "tokens": [6, 16]},
            {"count": 25, "sentences": 2, "tokens": [16, 6]},
            {"count": 25, "sentences": 2, "tokens": [6]},
            [25, 2, [6, 16]],
        ):
            rules, err = rules_of(bad)
            self.assertIsNone(rules, bad)
            self.assertTrue(err.startswith("check must be"), bad)

    def test_the_pronomen_set(self) -> None:
        words, rules, problems = load_set(LESSONS_ROOT / "pronomen")
        self.assertEqual(problems, [])
        self.assertEqual(rules, RULES)
        self.assertEqual(len(words), 27)
        spelled = [w.w for w in words.values()]
        self.assertEqual(
            [spelled.count(w) for w in ("sie", "Sie", "es", "ihm", "uns", "euch", "ihr")], [4, 2, 2, 2, 2, 2, 2]
        )
        _, a1_rules, a1_problems = load_set(LESSONS_ROOT / "artsiom-a1-lessons")
        self.assertEqual((a1_rules, a1_problems), (None, []))


class SetRulesOfAnExample(unittest.TestCase):
    def problems(self, wid: str, german: str, rules: SetRules | None = RULES) -> list[str]:
        c = pronoun_checker(rules)
        return c.sentence(c.words[wid], [german, "Перевод."])[0]

    def test_good_examples(self) -> None:
        # the examples of PRONOUNS.md, and a capital at the start of the second sentence
        for wid, german in (
            ("er-dat", "Mein Bruder hat heute Geburtstag. Ich kaufe [[ihm]] ein Buch."),
            ("er-akk", "Der Kaffee ist kalt. Ich trinke [[ihn]] nicht."),
            ("sie-hoefl-dat", "Frau Weber, das ist Ihr Zimmer. Gefällt es [[Ihnen]]?"),
            ("sie-pl-dat", "Die Kinder sind müde. [[Ihnen]] ist kalt."),
            ("sie-akk", "Meine Mutter ist krank. Heute besuche ich [[sie]]."),
            ("sie-nom", "Meine Mutter ist krank. [[Sie]] bleibt heute zu Hause."),
        ):
            self.assertEqual(self.problems(wid, german), [], german)

    def test_two_sentences_the_mark_in_the_second(self) -> None:
        one = self.problems("er-akk", "Der Kaffee ist kalt und ich trinke [[ihn]] nicht.")
        self.assertIn("1 sentence(s) (need 2)", one)
        three = self.problems("er-akk", "Der Kaffee ist kalt. Ich trinke [[ihn]] nicht. Er ist alt.")
        self.assertIn("3 sentence(s) (need 2)", three)
        # no space after the dot: one sentence; a number with a dot ends none
        self.assertIn(
            "1 sentence(s) (need 2)", self.problems("er-akk", "Der Kaffee ist kalt.Ich trinke [[ihn]] nicht.")
        )
        self.assertEqual(self.problems("er-akk", "Der Kaffee ist um 7.30 kalt. Ich trinke [[ihn]] nicht."), [])
        first = self.problems("er-akk", "Ich trinke [[ihn]] nicht. Der Kaffee ist kalt.")
        self.assertEqual(first, ["the mark must be in the last sentence (sentence 2)"])
        small = self.problems("er-akk", "Der Kaffee ist kalt. ich trinke [[ihn]] nicht.")
        self.assertIn("sentence 2 must start with a capital letter or digit", small)

    def test_exactly_one_mark_that_is_the_word(self) -> None:
        self.assertIn("no [[mark]]", self.problems("er-akk", "Der Kaffee ist kalt. Ich trinke ihn nicht."))
        two = self.problems("er-akk", "Der Kaffee ist kalt. Ich trinke [[ihn]] und [[ihn]] nicht.")
        self.assertIn("2 marks (need exactly one)", two)
        self.assertEqual(
            self.problems("er-dat", "Der Kaffee ist kalt. Ich trinke [[ihn]] nicht."),
            ["mark [[ihn]] is not ihm"],
        )
        # a capital only at the start of a sentence, but always for Sie and Ihnen
        self.assertEqual(
            self.problems("sie-pl-dat", "Die Kinder sind müde. Ich gebe [[Ihnen]] Wasser."),
            ["mark [[Ihnen]]: ihnen has a capital only at the start of a sentence"],
        )
        self.assertEqual(
            self.problems("sie-hoefl-dat", "Frau Weber, das ist Ihr Zimmer. Gefällt es [[ihnen]]?"),
            ["mark [[ihnen]]: Ihnen is always written with a capital"],
        )

    def test_no_unmarked_form_of_the_word(self) -> None:
        self.assertEqual(
            self.problems("es-akk", "Es gibt ein Problem. Ich sehe [[es]] nicht."),
            ["unmarked form of the word: Es"],
        )
        self.assertEqual(
            self.problems("sie-akk", "Sie ist krank. Heute besuche ich [[sie]]."),
            ["unmarked form of the word: Sie"],
        )

    def test_the_number_of_tokens(self) -> None:
        self.assertIn("5 tokens (need 6-16)", self.problems("er-akk", "Der Kaffee. Ich trinke [[ihn]]."))
        long = "Der Kaffee ist heute sehr kalt. Ich trinke [[ihn]] heute nicht, morgen nicht und auch am Sonntag nicht."
        self.assertIn("18 tokens (need 6-16)", self.problems("er-akk", long))

    def test_without_the_key_the_rules_of_lessons_md(self) -> None:
        # one sentence of four tokens is fine for a word without conj, and a mark may be any form of the word
        self.assertEqual(self.problems("licht", "Das [[Licht]] ist an.", rules=None), [])
        self.assertIn("1 sentence(s) (need 2)", self.problems("licht", "Das [[Licht]] ist an."))
        self.assertIn("4 tokens (need 6-16)", self.problems("licht", "Das [[Licht]] ist an."))

    def test_a_verb_keeps_its_rules(self) -> None:
        self.assertEqual(self.problems("kommen", "Ich [[komme]] heute."), [])


class SetRulesOfACard(unittest.TestCase):
    def test_exactly_count_examples(self) -> None:
        c = pronoun_checker()
        word = c.words["er-dat"]
        problems, line = check_word(c, word, [example(n) for n in range(1, 26)])
        self.assertEqual(problems, [])
        self.assertEqual(line, "er-dat: 25 examples, 25 with one mark")
        problems, _ = check_word(c, word, [example(n) for n in range(1, 25)])
        self.assertEqual(problems, ["er-dat: 24 examples (need 25)"])
        problems, _ = check_word(c, word, [example(n) for n in range(1, 27)])
        self.assertEqual(problems, ["er-dat: 26 examples (need 25)"])

    def test_cards_of_one_spelling(self) -> None:
        # three cards spelled sie: each its own examples pass; one example under two of them does not
        c = pronoun_checker()
        nom = ["Meine Mutter ist krank. [[Sie]] bleibt heute zu Hause.", "Мама больна. Она сегодня дома."]
        plural = ["Die Kinder sind müde. Heute kommen [[sie]] nicht.", "Дети устали. Сегодня они не придут."]
        akk = ["Meine Mutter ist krank. Heute besuche ich [[sie]].", "Мама больна. Сегодня я её навещу."]
        files = {"sie-nom": [nom], "sie-pl-nom": [plural], "sie-akk": [akk]}

        def owners(files: dict[str, list]) -> dict[tuple[bool, str], set[str]]:
            out: dict[tuple[bool, str], set[str]] = {}
            for wid, data in files.items():
                for german, _ in data:
                    out.setdefault((False, validate_lessons.normalized(german)), set()).add(wid)
            return out

        for wid, data in files.items():
            problems, _ = check_word(c, c.words[wid], data, owners(files))
            self.assertEqual([p for p in problems if "examples (need" not in p], [], wid)
        files["sie-pl-nom"].append(nom)
        problems, _ = check_word(c, c.words["sie-nom"], [nom], owners(files))
        self.assertIn("sie-nom #1: same sentence also under sie-pl-nom — " + nom[0], problems)


class SetOption(unittest.TestCase):
    """--set: the folder data/lessons/<set id>/; missing example files are listed, not a problem."""

    def run_main(self, root: Path, *argv: str) -> tuple[int, str]:
        out = io.StringIO()
        with (
            mock.patch.object(validate_lessons, "LESSONS_ROOT", root),
            mock.patch.object(validate_lessons, "ROOT", root),
            contextlib.redirect_stdout(out),
        ):
            code = main(list(argv))
        return code, out.getvalue()

    def lessons(self, tmp: str, set_id: str, data: dict, examples: dict[str, list]) -> Path:
        folder = Path(tmp) / set_id
        (folder / "examples").mkdir(parents=True)
        (folder / "words.json").write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        for wid, ex in examples.items():
            (folder / "examples" / f"{wid}.json").write_text(json.dumps(ex, ensure_ascii=False), encoding="utf-8")
        return Path(tmp)

    def source(self, set_id: str, **top: object) -> dict:
        cards = [pronoun("er-akk", "ihn"), pronoun("er-dat", "ihm")]
        return {"format": 1, "id": set_id, "title": {"ru": "Т", "en": "T"}, **top, "words": cards}

    def test_a_set_by_its_folder(self) -> None:
        check = {"count": 25, "sentences": 2, "tokens": [6, 16]}
        with tempfile.TemporaryDirectory() as tmp:
            root = self.lessons(tmp, "probe", self.source("probe", check=check), {"er-dat": [example(1)]})
            code, out = self.run_main(root, "--set", "probe")
            self.assertEqual(code, 1, out)
            self.assertIn("er-dat: 1 examples (need 25)", out)
            self.assertIn("no file yet (1): er-akk", out)
            self.assertTrue(out.endswith("probe: checked 1 sentences of 1 word(s): 1 problem(s)\n"), out)
            # without its examples a set passes and lists the words without a file
            (Path(tmp) / "probe" / "examples" / "er-dat.json").unlink()
            code, out = self.run_main(root, "--set", "probe")
            self.assertEqual(code, 0, out)
            self.assertIn("no file yet (2): er-akk er-dat", out)
            # a named word without a file is a problem
            code, out = self.run_main(root, "--set", "probe", "er-dat")
            self.assertEqual(code, 1, out)
            self.assertIn("er-dat: no file probe/examples/er-dat.json", out)

    def test_a_folder_that_is_not_the_set(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = self.lessons(tmp, "probe", self.source("andere", check={"count": 25}), {})
            code, out = self.run_main(root, "--set", "probe")
            self.assertEqual(code, 1, out)
            self.assertIn("probe/words.json: check must be", out)
            self.assertIn("probe/words.json: id 'andere' is not the set's folder 'probe'", out)
            code, out = self.run_main(root, "--set", "nichts")
            self.assertEqual((code, out), (1, "nichts/words.json: no such file\n"))
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            main(["--set", "../probe"])


if __name__ == "__main__":
    unittest.main(warnings="ignore")  # validate_examples.py leaves its data files open
