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
from build_app import set_of, set_word, ship_examples, word_forms


def word(wid: str, answer: str) -> dict[str, Any]:
    return {"id": wid, "answer": answer}


class ShipExamples(unittest.TestCase):
    def test_translations_align_with_content_sentences(self) -> None:
        words = [word("w1", "Tag")]
        content = {"w1": ["Der [[Tag]] ist lang.", "Ein [[Tag]] hat 24 Stunden.", "Mein [[Tag]] war gut."]}
        tr = {"w1": {"Mein [[Tag]] war gut.": "Мой день был хорошим.", "Der [[Tag]] ist lang.": "День длинный."}}
        examples, ru = ship_examples(words, content, tr)
        self.assertEqual(examples["w1"], content["w1"])
        self.assertEqual(ru["w1"], ["День длинный.", None, "Мой день был хорошим."])

    def test_changed_sentences_and_words_without_translations(self) -> None:
        words = [word("w1", "Tag"), word("w2", "Nacht"), word("w3", "Woche")]
        content = {"w1": ["Der [[Tag]] ist kurz."], "w2": ["Die [[Nacht]] ist kalt."], "w3": []}
        tr = {"w1": {"Der [[Tag]] ist lang.": "День длинный."}, "w9": {"x": "y"}}
        examples, ru = ship_examples(words, content, tr)
        self.assertEqual(set(examples), {"w1", "w2"}, "a word without any sentence ships none")
        self.assertEqual(ru, {}, "no translation matches: nothing shipped")


def full_word(**extra: Any) -> dict[str, Any]:
    w = {
        "id": "w0007",
        "answer": "Tag",
        "set": "a1-core",
        "articles": ["der"],
        "plural": "Tage",
        "feminine": None,
        "pos": "noun",
        "freq": 0.75912,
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

    def test_empty_fields_are_left_out_and_the_word_is_the_fallback_gloss(self) -> None:
        w = full_word(articles=[], plural=None, pos="verb", answer="gehen")
        out = set_word(w, "  ", None, None, None)
        self.assertEqual(out, {"id": "w0007", "w": "gehen", "ru": "gehen", "pos": "verb", "f": 0.759})

    def test_a_verb_carries_its_present_tense(self) -> None:
        w = full_word(articles=[], plural=None, pos="verb", answer="aufstehen")
        conj = {"ich": "stehe auf", "du": "stehst auf"}
        out = set_word(w, "вставать", None, ["Ich [[stehe]] früh [[auf]]."], None, conj)
        self.assertEqual(out["conj"], conj)
        self.assertEqual(out["ex"], [["Ich [[stehe]] früh [[auf]]."]])

    def test_adjectives_get_their_endings(self) -> None:
        words = [full_word(id="w1", answer="klein"), full_word(id="w2", answer="Haus")]
        forms = word_forms(words, {"w2": ["Haus", "Häuser", 3]}, {"w1"})
        self.assertEqual(forms["w1"], ["kleine", "kleiner", "kleines", "kleinen", "kleinem"])
        self.assertEqual(forms["w2"], ["Haus", "Häuser"])

    def test_the_set_of_a_word_is_its_set_field(self) -> None:
        self.assertEqual(set_of(full_word(set="a1-extra")), "a1-extra")
        with self.assertRaises(SystemExit):
            set_of(full_word(set="a2"))
        with self.assertRaises(SystemExit):
            set_of(full_word(set=None))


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
