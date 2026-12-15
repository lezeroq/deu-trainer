"""Unit tests for tools/build_lessons.py: the set file without `mix` (words.json's order, the groups' own orders),
and with it (one order for every group, the even spread of the words, every past card after its verb); `check` left
out; --set (the folder of a set, its own output file).

Usage: python3 tools/test_build_lessons.py   (part of `make test`)
"""

import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path
from typing import Any
from unittest import mock

import build_lessons
from build_lessons import LESSONS, LESSONS_ROOT, build, main, mix_groups, past_after_verb


def group(gid: str, order: int) -> dict[str, Any]:
    return {"id": gid, "title": {"ru": gid, "en": gid}, "order": order}


def word(wid: str, gid: str) -> dict[str, Any]:
    return {"id": wid, "group": gid, "w": wid, "ru": "слово"}


def past(wid: str, gid: str, of: str) -> dict[str, Any]:
    return {**word(wid, gid), "pos": "past", "of": of}


def source(groups: list[dict[str, Any]], words: list[dict[str, Any]], **top: Any) -> dict[str, Any]:
    return {"format": 1, "id": "test", "title": {"ru": "Тест", "en": "Test"}, **top, "groups": groups, "words": words}


def build_in(data: dict[str, Any], examples: dict[str, list] | None = None) -> tuple[dict[str, Any], list[str]]:
    """build() over a lessons folder with words.json = `data` and examples/<id>.json = `examples`: the set and the
    problems."""
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)
        (folder / "examples").mkdir()
        (folder / "words.json").write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        for wid, ex in (examples or {}).items():
            (folder / "examples" / f"{wid}.json").write_text(json.dumps(ex, ensure_ascii=False), encoding="utf-8")
        result, _, problems = build(folder)
    return result, problems


def built(data: dict[str, Any], examples: dict[str, list] | None = None) -> dict[str, Any]:
    """build_in() of a source without problems: the set."""
    result, problems = build_in(data, examples)
    if problems:
        raise AssertionError(problems)
    return result


def ids(words: list[dict[str, Any]]) -> list[str]:
    return [w["id"] for w in words]


# groups of 4, 2 and 1 words, written group by group: the keys are a 1/8 3/8 5/8 7/8, b 1/4 3/4, c 1/2
GROUPS = [group("a", 1), group("b", 2), group("c", 3)]
WORDS = [word(w, w[0]) for w in ("a0", "a1", "a2", "a3", "b0", "b1", "c0")]


class NoMix(unittest.TestCase):
    def test_the_order_of_words_json(self) -> None:
        data = source(GROUPS, WORDS)
        result = built(data, {"a0": [["Das ist [[a0]].", "Это a0."]]})
        self.assertEqual(result["groups"], GROUPS)
        self.assertEqual(ids(result["words"]), ids(WORDS))
        self.assertEqual(result["words"][0]["ex"], [["Das ist [[a0]].", "Это a0."]])
        self.assertEqual(list(result), ["format", "id", "title", "groups", "words"])

    def test_false_is_the_same_as_none(self) -> None:
        plain = json.dumps(built(source(GROUPS, WORDS)), ensure_ascii=False, indent=2)
        off = json.dumps(built(source(GROUPS, WORDS, mix=False)), ensure_ascii=False, indent=2)
        self.assertEqual(off, plain)


class Mix(unittest.TestCase):
    def test_even_spread(self) -> None:
        result = built(source(GROUPS, WORDS, mix=True))
        self.assertEqual(ids(result["words"]), ["a0", "b0", "a1", "c0", "a2", "b1", "a3"])

    def test_mix_is_not_written(self) -> None:
        result = built(source(GROUPS, WORDS, mix=True))
        self.assertNotIn("mix", result)
        self.assertEqual(list(result), ["format", "id", "title", "groups", "words"])

    def test_every_group_at_the_smallest_order(self) -> None:
        groups = [group("a", 4), group("b", 2), group("c", 7)]
        result = built(source(groups, WORDS, mix=True))
        self.assertEqual(result["groups"], [group("a", 2), group("b", 2), group("c", 2)])

    def test_a_group_keeps_its_file_order_wherever_its_words_are(self) -> None:
        words = [word("b0", "b"), word("a0", "a"), word("a1", "a"), word("b1", "b")]
        _, mixed = mix_groups([group("a", 1), group("b", 2)], words)
        self.assertEqual(ids(mixed), ["a0", "b0", "a1", "b1"])

    def test_a_tie_goes_by_group_order_then_file_position(self) -> None:
        # x: 1/6 1/2 5/6; y and z: 1/2
        groups = [group("x", 2), group("y", 1), group("z", 1)]
        words = [word("x0", "x"), word("x1", "x"), word("x2", "x"), word("z0", "z"), word("y0", "y")]
        _, mixed = mix_groups(groups, words)
        self.assertEqual(ids(mixed), ["x0", "z0", "y0", "x1", "x2"])


class Check(unittest.TestCase):
    """`check`, the set's own rules for validate_lessons.py, is for the tools only."""

    def test_check_is_not_written(self) -> None:
        rules = {"count": 25, "sentences": 2, "tokens": [6, 16]}
        for mix in (True, False):
            result = built(source(GROUPS, WORDS, mix=mix, check=rules))
            self.assertEqual(list(result), ["format", "id", "title", "groups", "words"], mix)


class SetOption(unittest.TestCase):
    """--set: data/lessons/<set id>/ into sets/<set id>.json (or --out)."""

    def run_main(self, *argv: str) -> tuple[int, str]:
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = main(list(argv))
        return code, out.getvalue()

    def test_the_pronomen_set(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "pronomen.json"
            code, printed = self.run_main("--set", "pronomen", "--out", str(out))
            self.assertEqual(code, 0, printed)
            result = json.loads(out.read_text(encoding="utf-8"))
        self.assertEqual(list(result), ["format", "id", "title", "groups", "words"])
        self.assertEqual(result["id"], "pronomen")
        self.assertEqual([g["order"] for g in result["groups"]], [1, 1, 1])
        # mixed: pronoun by pronoun, each in the three cases
        self.assertEqual(ids(result["words"])[:6], ["ich-nom", "ich-akk", "ich-dat", "du-nom", "du-akk", "du-dat"])
        self.assertEqual(ids(result["words"])[-3:], ["sie-hoefl-nom", "sie-hoefl-akk", "sie-hoefl-dat"])
        self.assertEqual(len(result["words"]), 27)

    def test_the_default_output_is_the_set_s_file(self) -> None:
        self.assertEqual(build_lessons.OWN_SETS, build_lessons.ROOT / "sets")
        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(build_lessons, "OWN_SETS", Path(tmp)):
            code, printed = self.run_main("--set", "pronomen")
            self.assertEqual(code, 0, printed)
            self.assertEqual([p.name for p in Path(tmp).iterdir()], ["pronomen.json"])

    def test_a_folder_that_is_not_the_set(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp) / "probe"
            (folder / "examples").mkdir(parents=True)
            (folder / "words.json").write_text(json.dumps(source(GROUPS, WORDS)), encoding="utf-8")
            out = Path(tmp) / "out.json"
            with mock.patch.object(build_lessons, "LESSONS_ROOT", Path(tmp)):
                code, printed = self.run_main("--set", "probe", "--out", str(out))
                self.assertEqual(code, 1)
                self.assertIn("words.json: id 'test' is not the set's folder 'probe'", printed)
                self.assertFalse(out.exists())
                code, printed = self.run_main("--set", "nichts", "--out", str(out))
                self.assertEqual(code, 1)
                self.assertIn("nichts/words.json: no such file", printed)
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            main(["--set", "../probe"])
        self.assertEqual(LESSONS, LESSONS_ROOT / "artsiom-a1-lessons", "the default set")


class MixNeedsOrderAndGroup(unittest.TestCase):
    """`order` of a group and `group` of a word are optional in the set format; mixing needs them."""

    def test_a_group_without_order_is_a_problem(self) -> None:
        groups = [group("a", 1), {"id": "b", "title": {"ru": "b", "en": "b"}}, group("c", 3)]
        _, problems = build_in(source(groups, WORDS, mix=True))
        self.assertEqual(len(problems), 1, problems)
        self.assertRegex(problems[0], r"words\.json: mix needs an order for every group: b$")

    def test_a_word_without_group_is_a_problem(self) -> None:
        words = [*WORDS, {"id": "x0", "w": "x0", "ru": "слово"}]
        _, problems = build_in(source(GROUPS, words, mix=True))
        self.assertEqual(len(problems), 1, problems)
        self.assertRegex(problems[0], r"words\.json: mix needs a group for every word: x0$")

    def test_without_mix_neither_is_needed(self) -> None:
        groups = [{"id": "a", "title": {"ru": "a", "en": "a"}}]
        words = [{"id": "x0", "w": "x0", "ru": "слово"}]
        self.assertEqual(ids(built(source(groups, words))["words"]), ["x0"])


class PastAfterVerb(unittest.TestCase):
    def test_a_past_card_moves_to_right_after_its_verb(self) -> None:
        # v: 1/8 3/8 5/8 7/8, p: 1/4 3/4; v3-past lands before v3, ghost-past names no word
        groups = [group("v", 1), group("p", 2)]
        words = [word(f"v{i}", "v") for i in range(4)] + [past("v3-past", "p", "v3"), past("ghost-past", "p", "ghost")]
        _, mixed = mix_groups(groups, words)
        self.assertEqual(ids(mixed), ["v0", "v1", "v2", "ghost-past", "v3", "v3-past"])

    def test_cards_moved_to_one_verb_keep_their_order(self) -> None:
        # v: 1/4 3/4, p: 1/4 3/4; p's lower order puts both cards before their verb v1
        groups = [group("v", 1), group("p", 0)]
        words = [word("v0", "v"), word("v1", "v"), past("v1-a", "p", "v1"), past("v1-b", "p", "v1")]
        result_groups, mixed = mix_groups(groups, words)
        self.assertEqual(ids(mixed), ["v0", "v1", "v1-a", "v1-b"])
        self.assertEqual([g["order"] for g in result_groups], [0, 0])

    def test_a_card_after_its_verb_stays(self) -> None:
        words = [word("v0", "v"), word("x", "v"), past("v0-past", "p", "v0"), past("self-past", "p", "self-past")]
        self.assertEqual(past_after_verb(words), words)

    def test_the_lessons_set(self) -> None:
        result, _, problems = build(LESSONS)
        self.assertEqual(problems, [])
        where = {w["id"]: pos for pos, w in enumerate(result["words"])}
        for pos, w in enumerate(result["words"]):
            if w.get("pos") == "past" and w["of"] in where:
                self.assertGreater(pos, where[w["of"]], w["id"])
        self.assertNotIn("mix", result)


if __name__ == "__main__":
    unittest.main()
