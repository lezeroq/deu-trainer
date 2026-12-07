"""Unit tests for tools/validate_lessons.py: the words a written sentence may use.

Usage: python3 tools/test_validate_lessons.py   (part of `make test`)
"""

import unittest

from validate_lessons import Checker, Word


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


if __name__ == "__main__":
    unittest.main(warnings="ignore")  # validate_examples.py leaves its data files open
