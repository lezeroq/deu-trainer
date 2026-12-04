"""Unit tests for tools/build_app.py: which sentences are shipped, how their translations line up, the words of
the built-in set files, the owner's own sets (copied unchanged, not precached), and a whole build (Vite's pages,
the data, the version and the service worker) into a temporary folder.

Usage: python3 tools/test_build_app.py   (part of `make test`)
"""

import json
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from typing import Any

import build_app
from build_app import set_of, set_word, ship_examples, word_forms

ROOT = Path(__file__).resolve().parent.parent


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


def sw_value(sw: str, name: str) -> Any:
    """The value of `const <name> = ...;` in the built sw.js (a JSON string or list)."""
    m = re.search(rf"^const {name} = (.*?);$", sw, re.M | re.S)
    if not m:
        raise AssertionError(f"sw.js has no {name}")
    return json.loads(m.group(1))


class Build(unittest.TestCase):
    """One whole build into a temporary folder, as `python3 tools/build_app.py <out>` does it."""

    tmp: tempfile.TemporaryDirectory[str]
    out: Path

    @classmethod
    def setUpClass(cls) -> None:
        cls.tmp = tempfile.TemporaryDirectory()
        cls.out = Path(cls.tmp.name) / "deu-trainer"
        res = subprocess.run(
            [sys.executable, str(ROOT / "tools" / "build_app.py"), str(cls.out)],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )
        if res.returncode != 0:
            cls.tmp.cleanup()
            raise AssertionError(f"build failed ({res.returncode}):\n{res.stdout}\n{res.stderr}")

    @classmethod
    def tearDownClass(cls) -> None:
        cls.tmp.cleanup()

    def files(self) -> list[str]:
        return sorted(p.relative_to(self.out).as_posix() for p in self.out.rglob("*") if p.is_file())

    def test_vite_output_and_data_coexist(self) -> None:
        for rel in (
            "index.html",
            "next.html",
            "set-format.txt",
            "data/sets/index.json",
            "manifest.webmanifest",
            "icons/icon-192.png",
            "sw.js",
        ):
            self.assertTrue((self.out / rel).is_file(), f"{rel} is missing")

    def test_version_is_loaded_at_run_time(self) -> None:
        version = sw_value((self.out / "sw.js").read_text(encoding="utf-8"), "VERSION")
        found = []
        for rel in self.files():
            if not rel.endswith(".js") or rel in ("js/version.js", "sw.js"):
                continue
            src = (self.out / rel).read_text(encoding="utf-8")
            for spec in re.findall(r"""(?:\bfrom|\bimport)\s*\(?\s*["']([^"']*version\.js)["']""", src):
                target = ((self.out / rel).parent / spec).resolve()
                self.assertTrue(target.is_file(), f"{rel} imports {spec}, which is not built")
                m = re.search(r'VERSION = "([^"]+)"', target.read_text(encoding="utf-8"))
                self.assertIsNotNone(m, f"{spec} has no VERSION")
                assert m
                self.assertEqual(m.group(1), version, "the bundle's version.js is the one of sw.js")
                found.append(target)
        self.assertTrue(found, "no built script imports version.js")
        self.assertEqual({t.relative_to(self.out.resolve()).as_posix() for t in found}, {"js/version.js"})

    def test_precache_lists_every_built_file(self) -> None:
        assets = sw_value((self.out / "sw.js").read_text(encoding="utf-8"), "ASSETS")
        rest = [
            f for f in self.files() if f not in ("index.html", "sw.js", "js/version.js") and not f.startswith("sets/")
        ]
        self.assertEqual(assets, ["./", "js/version.js"] + rest)
        self.assertIn("next.html", assets)

    def test_built_references_are_relative(self) -> None:
        for page in ("index.html", "next.html"):
            html = (self.out / page).read_text(encoding="utf-8")
            refs = re.findall(r"""\b(?:src|href)\s*=\s*["']?([^"'\s>]*)""", html)
            self.assertTrue(refs, f"{page} references nothing")
            for ref in refs:
                self.assertFalse(ref.startswith("/"), f"{page}: {ref} is not relative")
                if not ref.startswith(("http:", "https:", "data:", "#")):
                    self.assertTrue((self.out / ref).is_file(), f"{page}: {ref} is not built")


class FailedVite(unittest.TestCase):
    def test_a_failed_vite_build_fails_the_build_and_leaves_no_output(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            # a Vite config whose page does not exist: Vite itself fails
            config = Path(tmp) / "broken.config.mjs"
            config.write_text(
                "export default { root: %s, build: { rollupOptions: { input: %s } } };\n"
                % (json.dumps(str(ROOT / "app")), json.dumps(str(Path(tmp) / "missing.html"))),
                encoding="utf-8",
            )
            out = Path(tmp) / "deu-trainer"
            out.mkdir()
            (out / "index.html").write_text("an older build")
            (out / "sw.js").write_text("an older build")
            saved = (build_app.VITE_CONFIG, build_app.DIST, sys.argv)
            build_app.VITE_CONFIG, sys.argv = config, ["build_app.py", str(out)]
            try:
                with self.assertRaises(SystemExit) as cm:
                    build_app.main()
            finally:
                build_app.VITE_CONFIG, build_app.DIST, sys.argv = saved
            self.assertIsInstance(cm.exception.code, str, "exits non-zero with a message")
            self.assertIn("vite build failed", str(cm.exception.code))
            self.assertFalse(out.exists(), "no output folder is left behind, old or half-written")


if __name__ == "__main__":
    unittest.main()
