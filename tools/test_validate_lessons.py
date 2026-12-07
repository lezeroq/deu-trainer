"""Unit tests for tools/validate_lessons.py: the words a written sentence may use, and a past card's sentences.

Usage: python3 tools/test_validate_lessons.py   (part of `make test`)
"""

import unittest

from validate_lessons import MIN_TENSE, Checker, Word, check_word, past_card_problems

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


if __name__ == "__main__":
    unittest.main(warnings="ignore")  # validate_examples.py leaves its data files open
