"""Unit tests for tools/build_app.py: which sentences are shipped and how their translations line up.

Usage: python3 tools/test_build_app.py   (part of `make test`)
"""

import unittest
from typing import Any

from build_app import mark_source_sentence, ship_examples


def word(wid: str, answer: str, src: list[str]) -> dict[str, Any]:
    return {"id": wid, "answer": answer, "source_examples": src}


class ShipExamples(unittest.TestCase):
    def test_translations_align_with_content_sentences(self) -> None:
        words = [word("w1", "Tag", ["Guten Tag!"])]
        content = {"w1": ["Der [[Tag]] ist lang.", "Ein [[Tag]] hat 24 Stunden.", "Mein [[Tag]] war gut."]}
        tr = {"w1": {"Mein [[Tag]] war gut.": "Мой день был хорошим.", "Der [[Tag]] ist lang.": "День длинный."}}
        examples, ru = ship_examples(words, content, tr)
        self.assertEqual(examples["w1"], content["w1"])
        self.assertEqual(ru["w1"], ["День длинный.", None, "Мой день был хорошим."])

    def test_source_list_sentences_are_keyed_by_the_raw_sentence(self) -> None:
        words = [word("w2", "Bahnhof", ["Wir holen dich vom Bahnhof ab.", "Ohne Treffer."])]
        tr = {"w2": {"Wir holen dich vom Bahnhof ab.": "Мы встретим тебя на вокзале."}}
        examples, ru = ship_examples(words, {}, tr)
        self.assertEqual(examples["w2"], ["Wir holen dich vom [[Bahnhof]] ab.", "Ohne Treffer."])
        self.assertEqual(ru["w2"], ["Мы встретим тебя на вокзале.", None])

    def test_changed_sentences_and_words_without_translations(self) -> None:
        words = [word("w1", "Tag", []), word("w2", "Nacht", []), word("w3", "Woche", [])]
        content = {"w1": ["Der [[Tag]] ist kurz."], "w2": ["Die [[Nacht]] ist kalt."]}
        tr = {"w1": {"Der [[Tag]] ist lang.": "День длинный."}, "w9": {"x": "y"}}
        examples, ru = ship_examples(words, content, tr)
        self.assertEqual(set(examples), {"w1", "w2"}, "a word without any sentence ships none")
        self.assertEqual(ru, {}, "no translation matches: nothing shipped")

    def test_content_replaces_source_list_sentences_and_their_translations(self) -> None:
        words = [word("w1", "Tag", ["Guten Tag!"])]
        tr = {"w1": {"Guten Tag!": "Добрый день!"}}
        examples, ru = ship_examples(words, {"w1": ["Ein [[Tag]]."]}, tr)
        self.assertEqual(examples["w1"], ["Ein [[Tag]]."])
        self.assertNotIn("w1", ru)

    def test_mark_source_sentence(self) -> None:
        self.assertEqual(mark_source_sentence("Er wohnt in Berlin.", "wohnen"), "Er [[wohnt]] in Berlin.")
        self.assertEqual(
            mark_source_sentence("Herzlich willkommen hier.", "Herzlich willkommen"), "[[Herzlich willkommen]] hier."
        )
        self.assertEqual(mark_source_sentence("Nichts passt.", "Tag"), "Nichts passt.")


if __name__ == "__main__":
    unittest.main()
