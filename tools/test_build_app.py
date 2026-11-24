"""Unit tests for tools/build_app.py: which sentences are shipped, how their translations line up, the words of
the built-in set files, and the owner's own sets (copied unchanged, not precached).

Usage: python3 tools/test_build_app.py   (part of `make test`)
"""

import json
import tempfile
import unittest
from pathlib import Path
from typing import Any

import build_app
from build_app import mark_source_sentence, set_word, ship_examples, word_forms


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


def full_word(**extra: Any) -> dict[str, Any]:
    w = {
        "id": "w0007",
        "answer": "Tag",
        "articles": ["der"],
        "plural": "Tage",
        "feminine": None,
        "ru": "день (сырое)",
        "pos": "noun",
        "freq": 0.75912,
        "source_examples": [],
    }
    w.update(extra)
    return w


class SetWords(unittest.TestCase):
    def test_a_word_in_the_set_format(self) -> None:
        out = set_word(full_word(), "день", ["Tag", "Tage"], ["Der [[Tag]].", "Ein [[Tag]]."], [None, "День."])
        self.assertEqual(
            out,
            {
                "id": "w0007",
                "w": "Tag",
                "ru": "день",
                "pos": "noun",
                "a": ["der"],
                "pl": "Tage",
                "forms": ["Tag", "Tage"],
                "ex": [["Der [[Tag]]."], ["Ein [[Tag]].", "День."]],
                "f": 0.759,
            },
        )

    def test_empty_fields_are_left_out_and_the_raw_gloss_is_the_fallback(self) -> None:
        w = full_word(articles=[], plural=None, pos="verb", answer="gehen")
        out = set_word(w, "  ", None, None, None)
        self.assertEqual(out, {"id": "w0007", "w": "gehen", "ru": "день (сырое)", "pos": "verb", "f": 0.759})

    def test_adjectives_get_their_endings(self) -> None:
        words = [full_word(id="w1", answer="klein"), full_word(id="w2", answer="Haus")]
        forms = word_forms(words, {"w2": ["Haus", "Häuser", 3]}, {"w1"})
        self.assertEqual(forms["w1"], ["kleine", "kleiner", "kleines", "kleinen", "kleinem"])
        self.assertEqual(forms["w2"], ["Haus", "Häuser"])


class OwnSets(unittest.TestCase):
    def test_own_sets_are_copied_unchanged_and_not_precached(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            own, dist = Path(tmp) / "sets", Path(tmp) / "dist"
            own.mkdir()
            (dist / "js").mkdir(parents=True)
            (dist / "index.html").write_text("x")
            text = '{ "format": 1,\n  "id": "k", "title": "K", "words": [{"w": "a", "ru": "b"}] }\n'
            (own / "k.json").write_text(text, encoding="utf-8")
            (own / "README.md").write_text("not a set")
            saved = (build_app.OWN_SETS, build_app.DIST)
            build_app.OWN_SETS, build_app.DIST = own, dist
            try:
                copied = build_app.copy_own_sets()
                self.assertEqual([p.name for p in copied], ["k.json"])
                self.assertEqual((dist / "sets" / "k.json").read_text(encoding="utf-8"), text)
                self.assertFalse((dist / "sets" / "README.md").exists())
                self.assertEqual(build_app.app_files(), ["index.html"], "own sets are not precached or hashed")
            finally:
                build_app.OWN_SETS, build_app.DIST = saved
        self.assertTrue(json.loads(text))


if __name__ == "__main__":
    unittest.main()
