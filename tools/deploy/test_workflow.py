"""Tests .github/workflows/deploy.yml: a push to a branch runs the checks and nothing that builds or deploys.

What must hold:

- the triggers are a push to `main`, `lezeroq/**` or `dependabot/**` and a manual run; no pull_request trigger of any
  kind;
- every job except `check` has `github.ref == 'refs/heads/main'` as a term of its `if:` joined by `&&` alone, so
  off `main` only `check` runs (`build` and `deploy` among the ones skipped);
- `permissions` is read-only, at the top and in every job;
- the `check` job names no `environment` and no `secrets` anywhere; `deploy` keeps the `production` environment;
- every action is pinned by a full commit SHA;
- the `build` job installs with `npm ci --ignore-scripts`: it has at least one step whose `run` holds `npm ci`, and
  each such `run` is exactly that line (no install script runs where the deploy's artifact is made).

The standard library has no YAML reader, so `read_yaml` reads the part of YAML the workflow uses: block mappings
and sequences by indentation, `[a, "b"]` lists, quoted and plain scalars, `|`/`>` blocks and `#` comments (a quote
counts only at the start of a value, as in YAML). It reads structure, so a comment or the text of a `run:` block
never counts as a job's `if:`; anything else (a duplicate key, a tab, an anchor, `{...}`, a value on more than one
line, a line it cannot place) is an error, and the test fails rather than guess. The cases after the first check
that the reader and the rules reject the ways the workflow could go wrong.

Usage: python3 tools/deploy/test_workflow.py   (part of `make test`)
"""

import re
import unittest
from pathlib import Path
from typing import Any

WORKFLOW = Path(__file__).resolve().parent.parent.parent / ".github" / "workflows" / "deploy.yml"
MAIN_ONLY = "github.ref == 'refs/heads/main'"
BRANCHES = ["main", "lezeroq/**", "dependabot/**"]
TRIGGERS = {"push", "workflow_dispatch"}
UNGATED_JOBS = {"check"}
PINNED = re.compile(r"[\w.-]+/[\w.-]+(/[\w./-]+)?@[0-9a-f]{40}")
IGNORE_SCRIPTS = "npm ci --ignore-scripts"

# a key and its colon: quoted, or a plain word
KEY = re.compile(r"""('(?:[^']|'')*'|"[^"\\]*"|[A-Za-z_][\w.-]*) *:(?= |$)""")
# (indent, the line without its comment, the text of the `|` or `>` block it opens)
Line = tuple[int, str, str | None]


class YamlError(ValueError):
    pass


def closing(text: str, start: int) -> int:
    """The index of the quote that closes the one at `start`."""
    quote, i = text[start], start + 1
    while i < len(text):
        if text[i] == quote and quote == "'" and text[i + 1 : i + 2] == "'":
            i += 2
        elif text[i] == quote:
            return i
        elif quote == '"' and text[i] == "\\":
            raise YamlError(f"an escape in a quoted value: {text!r}")
        else:
            i += 1
    raise YamlError(f"an unclosed quote: {text!r}")


def flow_list(text: str) -> tuple[list[str], int]:
    """The items of a `[...]` list at the start of `text`, as written, and the index of its `]`."""
    items: list[str] = []
    item, i = "", 1
    while i < len(text):
        ch = text[i]
        if ch in "'\"" and not item.strip():
            end = closing(text, i)
            item, i = item + text[i : end + 1], end + 1
            continue
        if ch in ",]":
            if item.strip() or ch == ",":
                items.append(item.strip())
            if ch == "]":
                return items, i
            item = ""
        elif ch in "[]{}" or (ch == "#" and item[-1:] in (" ", "")):
            raise YamlError(f"not supported in a list: {text!r}")
        else:
            item += ch
        i += 1
    raise YamlError(f"a list on more than one line: {text!r}")


def uncomment(text: str) -> str:
    """A value without its comment: a quoted value ends at its quote, a plain one at the first ` #`."""
    s = text.strip()
    if not s or s.startswith("#"):
        return ""
    if s[0] in "'\"":
        end = closing(s, 0)
    elif s[0] == "[":
        end = flow_list(s)[1]
    else:
        m = re.search(r"\s#", s)
        return s[: m.start()].rstrip() if m else s
    tail = s[end + 1 :].strip()
    if tail and not tail.startswith("#"):
        raise YamlError(f"text after a closing quote or bracket: {s!r}")
    return s[: end + 1]


def lines_of(text: str) -> list[Line]:
    raw = text.split("\n")
    out: list[Line] = []
    i = 0
    while i < len(raw):
        line = raw[i]
        i += 1
        if not line.strip() or line.strip().startswith("#"):
            continue
        indent = len(line) - len(line.lstrip(" "))
        if line[indent] == "\t":
            raise YamlError(f"a tab in the indentation: {line!r}")
        prefix = re.match(r"(?:-(?: +|$))*", line[indent:])
        assert prefix
        rest = line[indent + prefix.end() :]
        key = KEY.match(rest)
        head = line[indent : indent + prefix.end()] + (rest[: key.end()] if key else "")
        val = uncomment(rest[key.end() :] if key else rest)
        block = None
        if re.fullmatch(r"[|>][-+]?[1-9]?", val):
            # the block holds the lines indented deeper than its key (or than the line, for a bare `- |`)
            column = indent + prefix.end() if key else indent
            lines: list[str] = []
            while i < len(raw) and (not raw[i].strip() or len(raw[i]) - len(raw[i].lstrip(" ")) > column):
                lines.append(raw[i].strip())
                i += 1
            block, val = "\n".join(lines).strip(), "|"
        out.append((indent, (head + " " + val).strip(), block))
    return out


def scalar(text: str) -> str:
    if text[:1] in ("'", '"'):
        if closing(text, 0) != len(text) - 1:
            raise YamlError(f"text after a closing quote: {text!r}")
        return text[1:-1].replace("''", "'") if text[0] == "'" else text[1:-1]
    if text[:1] in ("&", "*", "!", "{", "[", "?", "%", "@", "`", "|", ">") or text.startswith("<<"):
        raise YamlError(f"not supported here: {text!r}")
    return text


def value(text: str) -> Any:
    return [scalar(item) for item in flow_list(text)[0]] if text.startswith("[") else scalar(text)


def is_item(text: str) -> bool:
    return text == "-" or text.startswith("- ")


def read_yaml(text: str) -> Any:
    lines = lines_of(text)
    if not lines:
        raise YamlError("empty")
    node, i = parse_block(lines, 0, lines[0][0])
    if i != len(lines):
        raise YamlError(f"cannot place this line: {lines[i][1]!r}")
    return node


def parse_block(lines: list[Line], i: int, indent: int) -> tuple[Any, int]:
    if i >= len(lines) or lines[i][0] != indent:
        raise YamlError("expected a block")
    return (parse_sequence if is_item(lines[i][1]) else parse_mapping)(lines, i, indent)


def parse_sequence(lines: list[Line], i: int, indent: int) -> tuple[list[Any], int]:
    items: list[Any] = []
    while i < len(lines) and lines[i][0] == indent and is_item(lines[i][1]):
        _, text, block = lines[i]
        rest = text[1:].lstrip(" ")
        if is_item(rest) or KEY.match(rest):
            # `- key: value` (or `- - x`): the rest of the line is the first line of a block at its own column
            column = indent + len(text) - len(rest)
            item, i = parse_block(lines[:i] + [(column, rest, block)] + lines[i + 1 :], i, column)
        elif block is not None:
            item, i = block, i + 1
        elif rest:
            item, i = value(rest), i + 1
        elif i + 1 < len(lines) and lines[i + 1][0] > indent:
            item, i = parse_block(lines, i + 1, lines[i + 1][0])
        else:
            raise YamlError("an empty list item")
        items.append(item)
    return items, i


def parse_mapping(lines: list[Line], i: int, indent: int) -> tuple[dict[str, Any], int]:
    mapping: dict[str, Any] = {}
    while i < len(lines) and lines[i][0] == indent:
        _, text, block = lines[i]
        m = KEY.match(text)
        if not m:
            raise YamlError(f"not a `key: value` line: {text!r}")
        key = scalar(m.group(1))
        if key in mapping:
            raise YamlError(f"duplicate key {key!r}")
        rest = text[m.end() :].strip()
        i += 1
        if block is not None:
            mapping[key] = block
        elif rest:
            mapping[key] = value(rest)
        elif i < len(lines) and (lines[i][0] > indent or (lines[i][0] == indent and is_item(lines[i][1]))):
            mapping[key], i = parse_block(lines, i, lines[i][0])
        else:
            mapping[key] = None
    if i < len(lines) and lines[i][0] > indent:
        raise YamlError(f"cannot place this line: {lines[i][1]!r}")
    return mapping, i


def main_only(condition: Any) -> bool:
    """True if the `if:` can only be true on main: `github.ref == 'refs/heads/main'` is one of its `&&` terms."""
    if not isinstance(condition, str):
        return False
    expr = " ".join(condition.split())
    wrapped = re.fullmatch(r"\$\{\{(.*)\}\}", expr)
    if wrapped:
        expr = wrapped.group(1).strip()
    # `${{ a }} && b` is a string to GitHub, and every non-empty string is true
    if "${{" in expr or "}}" in expr or "||" in expr:
        return False
    return MAIN_ONLY in [term.strip() for term in expr.split("&&")]


def uses_of(node: Any) -> list[str]:
    if isinstance(node, dict):
        return [str(v) for k, v in node.items() if k == "uses"] + [u for v in node.values() for u in uses_of(v)]
    if isinstance(node, list):
        return [u for item in node for u in uses_of(item)]
    return []


def strings_of(node: Any) -> list[str]:
    """Every key and every scalar in a tree."""
    if isinstance(node, dict):
        return [s for k, v in node.items() for s in [str(k), *strings_of(v)]]
    if isinstance(node, list):
        return [s for item in node for s in strings_of(item)]
    return [] if node is None else [str(node)]


def keys_of(node: Any) -> list[str]:
    if isinstance(node, dict):
        return [s for k, v in node.items() for s in [str(k), *keys_of(v)]]
    if isinstance(node, list):
        return [s for item in node for s in keys_of(item)]
    return []


def installs_of(job: Any) -> list[str]:
    """The `run` of every step of a job that holds `npm ci`."""
    steps = job.get("steps") if isinstance(job, dict) else None
    runs = [str(step.get("run", "")) for step in steps if isinstance(step, dict)] if isinstance(steps, list) else []
    return [run for run in runs if "npm ci" in run]


def read_only(permissions: Any) -> bool:
    return isinstance(permissions, dict) and all(v in ("read", "none") for v in permissions.values())


def problems(text: str) -> list[str]:
    """What is wrong with a workflow's text; an empty list when it holds to the rules of this file."""
    try:
        doc = read_yaml(text)
    except YamlError as e:
        return [f"cannot read the workflow: {e}"]
    if not isinstance(doc, dict):
        return ["the workflow is not a mapping"]
    on = doc.get("on")
    if not isinstance(on, dict):
        return ["`on:` is not a mapping of triggers"]
    found: list[str] = []
    pulls = sorted(t for t in on if t.startswith("pull_request"))
    if pulls:
        found.append(f"pull_request triggers: {pulls}")
    if set(on) != TRIGGERS:
        found.append(f"triggers are {sorted(on)}, want {sorted(TRIGGERS)}")
    push = on.get("push")
    if not isinstance(push, dict) or list(push) != ["branches"] or push["branches"] != BRANCHES:
        found.append(f"push is {push!r}, want branches {BRANCHES} alone")
    if doc.get("permissions") != {"contents": "read"}:
        found.append(f"top-level permissions are {doc.get('permissions')!r}, want contents: read")
    jobs = doc.get("jobs")
    if not isinstance(jobs, dict) or not jobs:
        return found + ["no jobs"]
    for name, job in jobs.items():
        if not isinstance(job, dict):
            found.append(f"job {name} is not a mapping")
            continue
        if name not in UNGATED_JOBS and not main_only(job.get("if")):
            found.append(f"job {name} can run off main: if: {job.get('if')!r}")
        if "permissions" in job and not read_only(job["permissions"]):
            found.append(f"job {name} has permissions {job['permissions']!r}")
    found += [f"no job {name}" for name in ("check", "build", "deploy") if name not in jobs]
    check = jobs.get("check")
    if "environment" in keys_of(check):
        found.append("job check names an environment")
    if "secrets" in keys_of(check) or any(re.search(r"\bsecrets\s*[.\[]", s) for s in strings_of(check)):
        found.append("job check refers to secrets")
    environment = jobs.get("deploy", {}).get("environment") if isinstance(jobs.get("deploy"), dict) else None
    name = environment.get("name") if isinstance(environment, dict) else environment
    if name != "production":
        found.append(f"job deploy has environment {environment!r}, want name production")
    installs = installs_of(jobs.get("build"))
    if not installs:
        found.append("job build has no `npm ci` step")
    found += [f"job build installs with {run!r}, want {IGNORE_SCRIPTS!r}" for run in installs if run != IGNORE_SCRIPTS]
    found += [f"not pinned by a commit SHA: {u}" for u in uses_of(jobs) if not PINNED.fullmatch(u)]
    return found


class Workflow(unittest.TestCase):
    text = WORKFLOW.read_text(encoding="utf-8")

    def test_the_workflow_holds_to_the_rules(self) -> None:
        self.assertEqual(problems(self.text), [])

    def test_only_check_runs_off_main(self) -> None:
        jobs = read_yaml(self.text)["jobs"]
        self.assertEqual({name for name, job in jobs.items() if not main_only(job.get("if"))}, UNGATED_JOBS)
        self.assertTrue(main_only(jobs["build"]["if"]))
        self.assertTrue(main_only(jobs["deploy"]["if"]))

    def test_the_browser_test_runs_in_check_against_a_build_outside_dist(self) -> None:
        runs = "\n".join(str(step.get("run", "")) for step in read_yaml(self.text)["jobs"]["check"]["steps"])
        lines = [line.strip() for line in runs.splitlines()]
        self.assertIn("python3 tools/build_app.py build/ci", lines)
        self.assertIn("make e2e-run WEB=build/ci", lines)
        self.assertNotIn("dist", runs)

    def changed(self, old: str, new: str) -> str:
        """The workflow with `old` replaced by `new`; `old` must be in it once, so no case passes for nothing."""
        self.assertEqual(self.text.count(old), 1, old)
        return self.text.replace(old, new)

    def gated(self, job: str, new: str) -> str:
        """The workflow with the `if:` line of a job replaced by `new` (`{}` in it stands for the line as it was)."""
        m = re.search(rf"(?m)^  {job}:\n(?:    .*\n)*?(    if: .*)$", self.text)
        if not m:
            self.fail(f"job {job} has no `if:` line")
        return self.text[: m.start(1)] + new.replace("{}", m.group(1)) + self.text[m.end(1) :]

    def assertRejected(self, text: str, why: str) -> None:
        found = problems(text)
        self.assertTrue(any(why in p for p in found), f"want a problem with {why!r}, got {found}")

    def test_a_job_without_the_main_check_is_rejected(self) -> None:
        for job in ("changes", "build", "deploy"):
            self.assertRejected(self.gated(job, ""), f"job {job} can run off main")
            self.assertRejected(self.gated(job, "    if: true"), f"job {job} can run off main")

    def test_the_main_check_in_a_comment_or_a_run_block_does_not_count(self) -> None:
        line = "    if: needs.changes.outputs.deploy == 'true'"
        in_run = f"      - run: |\n          if: {MAIN_ONLY}\n      - run: make deploy-build"
        self.assertEqual(self.text.count("      - run: make deploy-build"), 1)
        for text in (
            self.gated("build", f"{line} # && {MAIN_ONLY}"),
            self.gated("build", f"    if: it's # && {MAIN_ONLY}"),
            self.gated("build", f"    # if: {MAIN_ONLY}\n{line}"),
            self.gated("build", line).replace("      - run: make deploy-build", in_run),
        ):
            self.assertRejected(text, "job build can run off main")

    def test_a_main_check_that_can_be_bypassed_is_rejected(self) -> None:
        for condition in (
            f"{MAIN_ONLY} || always()",
            f"always() || {MAIN_ONLY}",
            "github.ref != 'refs/heads/main'",
            f'"!({MAIN_ONLY})"',
            f"${{{{ false }}}} && {MAIN_ONLY}",
        ):
            self.assertRejected(self.gated("deploy", f"    if: {condition}"), "job deploy can run off main")
        self.assertRejected(self.gated("deploy", "{}\n    if: always()"), "duplicate key 'if'")

    def test_the_main_check_may_be_wrapped(self) -> None:
        wrapped = f"    if: ${{{{ {MAIN_ONLY} && needs.changes.outputs.deploy == 'true' }}}}"
        self.assertEqual(problems(self.gated("build", wrapped)), [])

    def test_a_new_job_must_be_gated_too(self) -> None:
        text = self.text + "\n  publish:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: echo\n"
        self.assertRejected(text, "job publish can run off main")

    def test_pull_request_triggers_are_rejected(self) -> None:
        for trigger in ("pull_request:", "pull_request_target:", "pull_request:\n    branches: [main]"):
            text = self.changed("  workflow_dispatch:\n", f"  workflow_dispatch:\n  {trigger}\n")
            self.assertRejected(text, "pull_request triggers")

    def test_the_branches_are_main_lezeroq_and_dependabot_alone(self) -> None:
        old = '    branches: [main, "lezeroq/**", "dependabot/**"]\n'
        for new in (
            "    branches: [main]\n",
            '    branches: [main, "lezeroq/**"]\n',
            '    branches: [main, "lezeroq/**", "dependabot/**", "**"]\n',
            '    branches: [main, "lezeroq/**", "dependabot/**"]\n    tags: ["*"]\n',
        ):
            self.assertRejected(self.changed(old, new), "push is")
        block = (
            '    branches:\n      - main\n      - "lezeroq/**" # the owner\'s branches\n'
            '      - "dependabot/**" # Dependabot\'s update branches\n'
        )
        self.assertEqual(problems(self.changed(old, block)), [])

    def test_write_permissions_are_rejected(self) -> None:
        top = "permissions:\n  contents: read\n"
        self.assertRejected(self.changed(top, "permissions: write-all\n"), "top-level permissions")
        self.assertRejected(self.changed(top, "permissions:\n  contents: write\n"), "top-level permissions")
        job = "    permissions:\n      contents: read\n"
        self.assertRejected(self.changed(job, "    permissions:\n      contents: write\n"), "job changes has")

    def test_an_action_by_tag_is_rejected(self) -> None:
        sha = "cf430e030ddbb5b0abf93d22962f4752f3646cd9"
        old = f"actions/upload-artifact@{sha} # v7.0.2\n        with:\n          name: site"
        new = "actions/upload-artifact@v7\n        with:\n          name: site"
        self.assertRejected(self.changed(old, new), "not pinned by a commit SHA: actions/upload-artifact@v7")

    def test_check_gets_no_environment_and_no_secrets(self) -> None:
        job = "  check:\n    runs-on: ubuntu-24.04\n"
        self.assertRejected(
            self.changed(job, "  check:\n    environment: production\n    runs-on: ubuntu-24.04\n"), "names an"
        )
        step = "      - run: make check\n"
        for env in ("T: ${{ secrets.CLOUDFLARE_API_TOKEN }}", "T: ${{ secrets['CLOUDFLARE_API_TOKEN'] }}"):
            text = self.changed(step, f"{step}        env:\n          {env}\n")
            self.assertRejected(text, "job check refers to secrets")
        self.assertRejected(
            self.changed(step, f"{step}        with:\n          secrets: inherit\n"), "refers to secrets"
        )
        named = "      - name: Lint (no secrets here)\n        run: make check\n"
        self.assertEqual(problems(self.changed(step, named)), [])

    def test_deploy_keeps_the_production_environment(self) -> None:
        name = "      name: production\n"
        self.assertRejected(self.changed(name, "      name: staging\n"), "job deploy has environment")
        url = "      url: https://${{ vars.DEPLOY_HOST }}/\n"
        self.assertRejected(self.changed(f"    environment:\n{name}{url}", ""), "job deploy has environment None")
        self.assertEqual(problems(self.changed(f"    environment:\n{name}{url}", "    environment: production\n")), [])

    def test_build_installs_without_scripts(self) -> None:
        installs = installs_of(read_yaml(self.text)["jobs"]["build"])
        self.assertGreaterEqual(len(installs), 1)
        self.assertEqual(set(installs), {IGNORE_SCRIPTS})

    def test_a_build_install_with_scripts_is_rejected(self) -> None:
        old = f"      - run: {IGNORE_SCRIPTS}\n"
        self.assertRejected(self.changed(old, "      - run: npm ci\n"), "job build installs with")
        self.assertRejected(
            self.changed(old, f"      - run: |\n          {IGNORE_SCRIPTS}\n          npm ci\n"),
            "job build installs with",
        )
        self.assertRejected(self.changed(old, ""), "job build has no `npm ci`")

    def test_what_the_reader_refuses(self) -> None:
        self.assertRejected(self.text.replace("    runs-on", "\truns-on", 1), "a tab")
        self.assertRejected(
            self.changed("permissions:\n  contents: read\n", "permissions: &p\n  contents: read\n"), "&p"
        )
        self.assertRejected(self.changed("\nname: deploy\n", "\nname: deploy\n    stray: 1\n"), "cannot place")
        self.assertRejected(self.changed("\nname: deploy\n", "\nname: 'deploy\n"), "unclosed quote")


if __name__ == "__main__":
    unittest.main()
