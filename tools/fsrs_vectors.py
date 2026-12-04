"""Test vectors of the reference FSRS implementation for src/domain/fsrs.ts (DESIGN 14.10).

Prints JSON made by open-spaced-repetition/py-fsrs (the PyPI package `fsrs`, version 6 with 21 parameters):
first states by grade, recall, right and wrong reviews at several delays, intervals at the three targets of the
app, review chains, the fuzz range and fuzzed rests. Needs the package, so it is not part of `make check`; the
unit test reads the committed output, tools/fixtures/fsrs-vectors.json. Made with:

    uv run --no-project --with fsrs==6.3.4 python tools/fsrs_vectors.py > tools/fixtures/fsrs-vectors.json
    npx prettier --write tools/fixtures/fsrs-vectors.json
"""

import json
import sys
from datetime import datetime, timedelta, timezone
from importlib.metadata import version

import fsrs  # type: ignore[import-not-found]
import fsrs.scheduler as fsched  # type: ignore[import-not-found]
from fsrs import Card, Rating, Scheduler, State  # type: ignore[import-not-found]

START = datetime(2026, 1, 5, 12, 0, tzinfo=timezone.utc)
TARGETS = [0.95, 0.93, 0.9]
DELAYS = [0, 1, 2, 3, 5, 8, 13, 30, 90, 400]
STATES = [(2.3065, 2.1178), (1.2931, 5.1122), (8.2956, 1.0), (19.83, 2.12), (0.3, 9.6), (120.5, 6.4), (0.001, 10.0)]
GRADES = {"again": Rating.Again, "hard": Rating.Hard, "good": Rating.Good, "easy": Rating.Easy}


def scheduler(target: float = 0.9, maximum: int = 36500, fuzz: bool = False) -> Scheduler:
    return Scheduler(
        desired_retention=target,
        learning_steps=(),
        relearning_steps=(),
        maximum_interval=maximum,
        enable_fuzzing=fuzz,
    )


def card(s: float, d: float, at: datetime = START) -> Card:
    return Card(card_id=1, state=State.Review, stability=s, difficulty=d, due=at, last_review=at)


def first_states() -> dict:
    out = {}
    for name, rating in GRADES.items():
        c, _ = scheduler().review_card(Card(card_id=1), rating, review_datetime=START)
        out[name] = {"S": c.stability, "D": c.difficulty}
    return out


def recall_rows() -> list:
    sch = scheduler()
    return [
        {"t": t, "S": s, "R": sch.get_card_retrievability(card(s, 5.0), START + timedelta(days=t))}
        for s, _ in STATES
        for t in DELAYS
    ]


def review_rows() -> list:
    """Reviews a day or more after the last one (the same-day formula is not ported)."""
    rows = []
    for s, d in STATES:
        for t in DELAYS[1:]:
            for name in ("again", "hard", "good", "easy"):
                c, _ = scheduler().review_card(card(s, d), GRADES[name], review_datetime=START + timedelta(days=t))
                rows.append({"S": s, "D": d, "t": t, "grade": name, "S2": c.stability, "D2": c.difficulty})
    return rows


def interval_rows() -> list:
    stabilities = [0.001, 0.5, 1.2931, 2.3065, 3.7, 8.2956, 19.83, 43.09, 100.0, 300.0, 451.0, 1000.0]
    rows = []
    for target in TARGETS:
        for maximum in (36500, 180):
            sch = scheduler(target, maximum)
            for s in stabilities:
                rows.append({"S": s, "target": target, "max": maximum, "days": sch._next_interval(stability=s)})
    return rows


def chains() -> list:
    """Every review right, each one on the day the rest before it ended (no fuzz), as in DESIGN 14.1."""
    rows = []
    for target in TARGETS:
        for start in ("good", "hard", "easy"):
            sch = scheduler(target, 180)
            c, _ = sch.review_card(Card(card_id=1), GRADES[start], review_datetime=START)
            rests = []
            for _ in range(8):
                assert c.last_review is not None
                rest = (c.due - c.last_review).days
                rests.append(rest)
                c, _ = sch.review_card(c, Rating.Good, review_datetime=c.due)
            rows.append({"target": target, "first": start, "rests": rests})
    return rows


def fuzz_rows() -> list:
    rows = []
    real = fsched.random
    try:
        for maximum in (36500, 180):
            sch = scheduler(0.95, maximum, fuzz=True)
            for days in [*range(1, 41), *range(45, 201, 5)]:
                got = {}
                for r in (0.0, 0.25, 0.5, 0.75, 0.999999):
                    fsched.random = lambda r=r: r
                    got[str(r)] = sch._get_fuzzed_interval(interval=timedelta(days=days)).days
                rows.append({"days": days, "max": maximum, "fuzzed": got})
    finally:
        fsched.random = real
    return rows


def main() -> None:
    n = len(fsched.DEFAULT_PARAMETERS)
    if n != 21:
        sys.exit(f"fsrs {version('fsrs')} has {n} parameters, FSRS-6 has 21")
    out = {
        "source": f"py-fsrs (PyPI fsrs {version('fsrs')}), made by tools/fsrs_vectors.py",
        "parameters": list(fsched.DEFAULT_PARAMETERS),
        "first": first_states(),
        "recall": recall_rows(),
        "review": review_rows(),
        "interval": interval_rows(),
        "chains": chains(),
        "fuzz": fuzz_rows(),
    }
    assert fsrs is not None
    json.dump(out, sys.stdout, indent=1)
    print()


if __name__ == "__main__":
    main()
