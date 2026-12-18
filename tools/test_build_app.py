"""Unit tests for tools/build_app.py: which sentences are shipped, how their translations line up, the words of
the built-in set files, the owner's own sets (copied unchanged, not precached), the set check (a rejected file
warns, a crash of the check fails the build), a whole build (Vite's page, the data, the version and the
service worker) into a temporary folder, and one whose public/ holds dotfiles (none is built or precached).

Usage: python3 tools/test_build_app.py   (part of `make test`)
"""

import contextlib
import io
import json
import re
import shutil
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
        words = [
            full_word(id="w1", answer="klein"),
            full_word(id="w2", answer="Haus"),
            full_word(id="w3", answer="müde"),
        ]
        forms = word_forms(words, {"w2": ["Haus", "Häuser", 3]}, {"w1", "w3"})
        self.assertEqual(forms["w1"], ["kleine", "kleiner", "kleines", "kleinen", "kleinem"])
        self.assertEqual(forms["w2"], ["Haus", "Häuser"])
        # a stem's final e goes before an ending that starts with e, as the app's lookup does
        self.assertEqual(forms["w3"], ["müde", "müder", "müdes", "müden", "müdem"])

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


class SetCheck(unittest.TestCase):
    """build_app.check_sets: a set file that fails the check is a warning (a built-in set fails the build); a check
    that crashes fails the build."""

    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)
        self.dist = self.tmp / "deu-trainer"
        self.dist.mkdir()
        (self.dist / "index.html").write_text("a build")
        saved = (build_app.DIST, build_app.CHECK_SETS)
        build_app.DIST = self.dist

        def restore() -> None:
            build_app.DIST, build_app.CHECK_SETS = saved

        self.addCleanup(restore)

    def run_check(self, files: list[Path], rejected_fails: bool = False) -> tuple[str, SystemExit | None]:
        out = io.StringIO()
        exit_: SystemExit | None = None
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
            try:
                build_app.check_sets(files, "test set", rejected_fails)
            except SystemExit as e:
                exit_ = e
        return out.getvalue(), exit_

    def checker(self, source: str) -> None:
        """Replaces tools/check_sets.mjs with a script of `source`."""
        script = self.tmp / "checker.mjs"
        script.write_text(source, encoding="utf-8")
        build_app.CHECK_SETS = script

    def test_a_good_file_passes(self) -> None:
        good = self.tmp / "good.json"
        good.write_text('{ "format": 1, "id": "k", "title": "K", "words": [{ "w": "a", "ru": "b" }] }')
        out, exit_ = self.run_check([good])
        self.assertIsNone(exit_, out)
        self.assertIn("good.json: ok, set k, 1 words", out)
        self.assertNotIn("WARN", out)

    def test_a_rejected_file_is_a_warning(self) -> None:
        bad = self.tmp / "bad.json"
        bad.write_text('{ "format": 1, "id": "k", "words": [] }')
        out, exit_ = self.run_check([bad, self.tmp / "missing.json"])
        self.assertIsNone(exit_, f"a rejected file does not fail the build:\n{out}")
        self.assertIn("WARN test set: " + str(bad) + ": REJECTED", out)
        self.assertIn("missing.json: cannot be read", out)
        self.assertTrue(self.dist.exists(), "the build is kept")

    def test_a_rejected_built_in_file_fails_the_build(self) -> None:
        bad = self.tmp / "bad.json"
        bad.write_text('{ "format": 1, "id": "k", "words": [] }')
        out, exit_ = self.run_check([bad], rejected_fails=True)
        self.assertIsNotNone(exit_, f"a rejected built-in set fails the build:\n{out}")
        assert exit_
        self.assertEqual(exit_.code, "test set: rejected by the app's set check")
        self.assertIn(str(bad) + ": REJECTED", out, "the reason is shown")
        self.assertFalse(self.dist.exists(), "a failed build leaves no output behind")

    def assert_crash(self, source: str, text: str) -> None:
        self.checker(source)
        good = self.tmp / "good.json"
        good.write_text("{}")
        out, exit_ = self.run_check([good])
        self.assertIsNotNone(exit_, f"a crash of the check fails the build:\n{out}")
        assert exit_
        self.assertIsInstance(exit_.code, str)
        self.assertIn("test set: the set check crashed", str(exit_.code))
        self.assertIn(text, out, "the crash's output is shown")
        self.assertFalse(self.dist.exists(), "a failed build leaves no output behind")

    def test_an_exception_in_the_check_fails_the_build(self) -> None:
        self.assert_crash('throw new Error("the checker broke");\n', "the checker broke")

    def test_a_missing_module_fails_the_build(self) -> None:
        self.assert_crash('import "./no-such-module.js";\n', "ERR_MODULE_NOT_FOUND")

    def test_a_ts_file_the_check_cannot_load_fails_the_build(self) -> None:
        (self.tmp / "broken.ts").write_text("export const x: number = ;\n", encoding="utf-8")
        self.assert_crash('import "./broken.ts";\n', "cannot transpile")

    def test_the_check_runs_through_the_ts_hook(self) -> None:
        # an enum: Node's own type stripping refuses it (and Ubuntu's node strips nothing), so only the hook of
        # tools/ts-hooks.mjs runs this module; the check script imports src/**/*.ts the same way
        (self.tmp / "lib").mkdir()
        (self.tmp / "lib" / "level.ts").write_text(
            'enum Level {\n  Card,\n  Choice,\n}\nexport const name = (n: number): string => Level[n] ?? "?";\n',
            encoding="utf-8",
        )
        (self.tmp / "lib" / "mod.ts").write_text(
            'import { name } from "./level.ts";\nexport const shown: string = name(1);\n', encoding="utf-8"
        )
        self.checker('import { shown } from "./lib/mod.ts";\nconsole.log(`hook ok: ${shown}`);\n')
        out, exit_ = self.run_check([self.tmp / "any.json"])
        self.assertIsNone(exit_, out)
        self.assertIn("hook ok: Choice", out)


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
            "set-format.txt",
            "data/sets/index.json",
            "manifest.webmanifest",
            "icons/icon-192.png",
            "icons/icon.svg",
            "icons/apple-touch-icon.png",
            "sw.js",
        ):
            self.assertTrue((self.out / rel).is_file(), f"{rel} is missing")

    def test_one_page(self) -> None:
        self.assertEqual([f for f in self.files() if f.endswith(".html")], ["index.html"], "one page, index.html")
        html = (self.out / "index.html").read_text(encoding="utf-8")
        modules = [
            m.group(1)
            for tag in re.findall(r"<script\b[^>]*>", html)
            if re.search(r"\stype=[\"']?module", tag)
            for m in [re.search(r"""\ssrc=["']?([^"'\s>]*)""", tag)]
            if m
        ]
        self.assertEqual(len(modules), 1, f"one module script ({modules})")
        self.assertRegex(modules[0], r"^(\./)?js/index-[^/]+\.js$", "the page's script is js/index-<hash>.js")
        self.assertFalse((self.out / "js" / "app.js").exists(), "no js/app.js is built")
        self.assertEqual([f for f in self.files() if f.endswith("app.css")], [], "no app.css is built")

    def test_public_files_keep_their_paths(self) -> None:
        public = ROOT / "public"
        sources = [public / "manifest.webmanifest", *sorted((public / "icons").iterdir())]
        self.assertGreater(len(sources), 1, "public/ holds the manifest and the icons")
        for src in sources:
            rel = src.relative_to(public).as_posix()
            built = self.out / rel
            self.assertTrue(built.is_file(), f"{rel} is not built at its path")
            self.assertEqual(built.read_bytes(), src.read_bytes(), f"{rel} is not the same bytes")

    def test_the_manifest_names_no_path(self) -> None:
        # The app is served at /deu-trainer/ here and at a site's root in production: the manifest's URLs resolve
        # against its own; without "id" the app's id is its start_url.
        manifest = json.loads((self.out / "manifest.webmanifest").read_text(encoding="utf-8"))
        self.assertEqual((manifest.get("start_url"), manifest.get("scope")), ("./", "./"))
        self.assertNotIn("id", manifest)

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
        self.assertEqual([a for a in assets if a.endswith(".html")], [], "no page is precached by its name")

    def test_built_references_are_relative(self) -> None:
        for page in ("index.html",):
            html = (self.out / page).read_text(encoding="utf-8")
            refs = re.findall(r"""\b(?:src|href)\s*=\s*["']?([^"'\s>]*)""", html)
            self.assertTrue(refs, f"{page} references nothing")
            for ref in refs:
                self.assertFalse(ref.startswith("/"), f"{page}: {ref} is not relative")
                if not ref.startswith(("http:", "https:", "data:", "#")):
                    self.assertTrue((self.out / ref).is_file(), f"{page}: {ref} is not built")


class PublicDotfiles(unittest.TestCase):
    """A dotfile in public/ (an editor's swap file, .DS_Store, .gitkeep) is neither built nor precached: Vite's
    publicDir copies every file. A whole build (build_app.main()) whose Vite config is vite.config.ts with publicDir a
    copy of public/ that holds dotfiles; public/ itself is not touched."""

    def test_a_dotfile_in_public_is_neither_built_nor_precached(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            public = Path(tmp) / "public"
            shutil.copytree(ROOT / "public", public)
            (public / ".DS_Store").write_text("x")
            (public / "icons" / ".icon.svg.swp").write_text("x")
            (public / ".hidden").mkdir()
            (public / ".hidden" / "file.txt").write_text("x")
            config = Path(tmp) / "dotfiles.config.ts"
            config.write_text(
                "import base from %s;\nexport default { ...base, publicDir: %s };\n"
                % (json.dumps(str(ROOT / "vite.config.ts")), json.dumps(str(public))),
                encoding="utf-8",
            )
            out = Path(tmp) / "deu-trainer"
            saved = (build_app.VITE_CONFIG, build_app.DIST, sys.argv)
            build_app.VITE_CONFIG, sys.argv = config, ["build_app.py", str(out)]
            try:
                with contextlib.redirect_stdout(io.StringIO()):
                    build_app.main()
            finally:
                build_app.VITE_CONFIG, build_app.DIST, sys.argv = saved
            built = sorted(p.relative_to(out).as_posix() for p in out.rglob("*"))
            self.assertIn("icons/icon.svg", built, "public/ is built")
            self.assertEqual([f for f in built if any(part.startswith(".") for part in f.split("/"))], [])
            assets = sw_value((out / "sw.js").read_text(encoding="utf-8"), "ASSETS")
            self.assertEqual([a for a in assets if any(part.startswith(".") for part in a.split("/"))], ["./"])


class FailedVite(unittest.TestCase):
    def test_a_failed_vite_build_fails_the_build_and_leaves_no_output(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            # a Vite config whose page does not exist: Vite itself fails
            config = Path(tmp) / "broken.config.mjs"
            config.write_text(
                "export default { root: %s, build: { rollupOptions: { input: %s } } };\n"
                % (json.dumps(str(ROOT)), json.dumps(str(Path(tmp) / "missing.html"))),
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


class BuildAndSetCheck(unittest.TestCase):
    """A whole build (build_app.main()) with a rejected own set, and with a set check that crashes."""

    def build(self, tmp: Path, own_set: str, checker: str | None) -> tuple[Path, str, SystemExit | None]:
        own = tmp / "sets"
        own.mkdir()
        (own / "own.json").write_text(own_set, encoding="utf-8")
        out = tmp / "deu-trainer"
        saved = (build_app.OWN_SETS, build_app.CHECK_SETS, build_app.DIST, sys.argv)
        build_app.OWN_SETS, sys.argv = own, ["build_app.py", str(out)]
        if checker is not None:
            (tmp / "checker.mjs").write_text(checker, encoding="utf-8")
            build_app.CHECK_SETS = tmp / "checker.mjs"
        log = io.StringIO()
        exit_: SystemExit | None = None
        try:
            with contextlib.redirect_stdout(log), contextlib.redirect_stderr(log):
                build_app.main()
        except SystemExit as e:
            exit_ = e
        finally:
            build_app.OWN_SETS, build_app.CHECK_SETS, build_app.DIST, sys.argv = saved
        return out, log.getvalue(), exit_

    def test_a_rejected_set_file_is_a_warning_and_the_build_goes_on(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            out, log, exit_ = self.build(Path(tmp), '{ "format": 1, "words": [] }', None)
            self.assertIsNone(exit_, log)
            self.assertRegex(log, r"WARN own set \(sets/\): \S*own\.json: REJECTED")
            self.assertTrue((out / "sw.js").is_file() and (out / "sets" / "own.json").is_file())

    def test_a_rejected_built_in_set_fails_the_build(self) -> None:
        # a check that rejects every file: the built-in sets are checked first, and their rejection ends the build
        rejecting = "for (const f of process.argv.slice(2)) console.log(`${f}: REJECTED`);\nprocess.exitCode = 2;\n"
        with tempfile.TemporaryDirectory() as tmp:
            out, log, exit_ = self.build(Path(tmp), "{}", rejecting)
            self.assertIsNotNone(exit_, log)
            assert exit_
            self.assertEqual(exit_.code, "built-in set: rejected by the app's set check")
            self.assertRegex(log, r"a1-core\.json: REJECTED")
            self.assertFalse(out.exists(), "no output folder is left behind")

    def test_a_crash_of_the_set_check_fails_the_build(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            out, log, exit_ = self.build(Path(tmp), "{}", 'import "./no-such-module.js";\n')
            self.assertIsNotNone(exit_, log)
            assert exit_
            self.assertEqual(exit_.code, "built-in set: the set check crashed (exit 1)")
            self.assertIn("ERR_MODULE_NOT_FOUND", log)
            self.assertFalse(out.exists(), "no output folder is left behind")


if __name__ == "__main__":
    unittest.main()
