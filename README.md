# Deutsch Trainer

An offline phone app for learning German words, for Russian speakers. Open it in a browser, add it to the home
screen, and it works without a connection. There is no server and no account: your progress stays on your device.

Try it at https://deu.artsiomkaval.com/

## What it does

- It has 1,973 German words in two built-in sets: the default set (938 words, on by default) and the second
  built-in set (1,035 more words, off by default). You switch sets in Settings.
- Every word has a Russian translation and example sentences with Russian translations. A noun shows its article,
  plural and feminine form. You can tap any word in a sentence to see its card.
- You learn a word through seven kinds of exercise: a card, a choice of two, missing vowels, letter tiles, letter
  tiles with extra letters, a sentence with a gap, and recall from the translation.
- A verb shows its present forms on the card, with the irregular parts highlighted, and gets extra exercises on the
  irregular forms.
- Drills practise one topic, articles or verb forms, over the words you already know. A RANDOM mode asks endless
  exercises over learned words. Statistics show your time, accuracy and a calendar of learned and reviewed words.
- The interface is Russian or English, light or dark. The app speaks German when the browser has a German voice.

## How learning works

A new word climbs levels 0 to 4, one exercise each: card, choice of two, vowels, letter tiles, tiles with extra
letters. After a right answer the word comes back 8 to 14 exercises later, after a wrong one 20 to 30 exercises
later. Two wrong answers at a level move the word one level down. At the review stage the word gets the gap
sentence (level 5) and recall (level 5a). When you have passed both, the word is learned and rests. New words come
ten at a time, most frequent first, whenever fewer than five words are left at levels 0 to 2.

A learned word rests until the chance that you still remember it falls to a target. The default target is 95 %;
Settings offers 93 % and 90 %. The schedule is FSRS 6 with its default parameters. A right review lengthens the
rest, a wrong one shortens it, and the word stays in the queue until you answer it right. With the default target
a word you never miss rests 1, 3, 8, 19, 43, 89 and 175 days. The longest rest is 180 days, and a word that rests
21 days or more counts as mastered. The button "Уже знаю" marks a word learned at once, with a first rest of
3 days.

A verb with forms goes through levels 0 to 4 for the infinitive, then through levels 1a and 4a for the forms that
differ from the regular pattern. Level 5 is one example sentence with the form typed into the gap. A regular
verb skips 1a and 4a. Its reviews ask one sentence each, a different person every time.

In a drill, a wrong answer comes back after 3 to 6 other items. A drill answer counts in the day's statistics but
changes nothing in the learning schedule. The topic appears on the home screen once it has 5 items.

Every answer is saved on the device at once. In Settings you can save your progress to a file and load it on another
device. The app reads and imports only the current shape of progress; there is no backward compatibility with older
saves. The rules are in [`docs/design/DESIGN.md`](docs/design/DESIGN.md).

## Your own words

You can add a set under Settings → Word sets → Sets and groups → Add a set, from a file or from a link. A set is
one JSON file with a title and words, and optionally groups. The order number of a group decides what is learned
first, across all sets. The format is in [`docs/SET_FORMAT.md`](docs/SET_FORMAT.md).

Files in `sets/` are served next to the app, see [`sets/README.md`](sets/README.md). The repository has two
examples: `sets/artsiom-a1-lessons.json`, 206 words in eight groups (68 verbs, 67 of them with all their present
forms, sentence cards and past cards), and `sets/pronomen.json`, the personal pronouns.

## Run it locally

You need GNU make 4.3 or newer, Python 3.11 or newer (standard library only) and Node 22 or newer. `uv` and Google
Chrome are only needed for linting and the end-to-end test.

```sh
make setup      # once: npm ci and uv sync (linters, formatters, the e2e driver)
make            # build the app into dist/ from index.html, src/ and data/
make serve      # http://127.0.0.1:8789/ (add ?debug for the test helpers)
make typecheck  # type-check the TypeScript and Svelte code (part of make check)
make check      # lint, type check, unit tests and data validators; run it before every commit
make e2e        # click through every screen in headless Chrome, screenshots in build/e2e/
make upgrade WEB=<dir> # install the app phones run (main), then update it to the build in <dir>: build/upgrade/
make simulate   # play a virtual learner against the engine and print the queue numbers
make check-sets # check your own sets in sets/ with the app's set check
```

`make help` lists every target. The build works with whatever content exists. A word without a translation shows
its German word.

A push to `main` checks, builds and deploys through `.github/workflows/deploy.yml`. A push to a `lezeroq/**` branch
or to Dependabot's `dependabot/**` only runs the check job: `make check` and the browser test.
`make deploy` from a laptop needs settings that live outside the repository; `tools/deploy/deploy.sh` lists them.

## Documents

| Document                                                         | What is in it                                                                |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| [`docs/SET_FORMAT.md`](docs/SET_FORMAT.md)                       | The file format of a word set                                                |
| [`docs/design/DESIGN.md`](docs/design/DESIGN.md)                 | What the app does and the rules it follows                                   |
| [`docs/design/ARCHITECTURE.md`](docs/design/ARCHITECTURE.md)     | The layers of the code, how state reaches the screens, the build and CI      |
| [`docs/design/IMPLEMENTATION.md`](docs/design/IMPLEMENTATION.md) | Where the code makes a choice the design leaves open, and simulation results |
| [`docs/design/CONTENT.md`](docs/design/CONTENT.md)               | How translations, forms and example sentences are made and checked           |
| [`docs/design/LESSONS.md`](docs/design/LESSONS.md)               | How the example sentences of the lessons set are written                     |
| [`docs/design/PRONOUNS.md`](docs/design/PRONOUNS.md)             | How the pronouns set is built                                                |
| [`docs/design/REVIEW.md`](docs/design/REVIEW.md)                 | When a change gets an independent review, and how                            |
| [`AGENTS.md`](AGENTS.md)                                         | The layout of the code and the rules for changing it                         |

## Licence

- Code, everything that is not content: MIT, see [`LICENSE`](LICENSE).
- Content, everything under `data/` and `sets/` and the data files the build makes from them (the word sets in
  `dist/data/`): CC BY-SA 4.0, see [`LICENSE-DATA`](LICENSE-DATA). The bare list of German words may be
  reused freely. The translations, example sentences and their translations need the credit line
  "Artsiom Kaval, https://github.com/lezeroq/deu-trainer".
- The frequency values in `data/words.json` and the frequency bars of the app derive from
  [wordfreq](https://github.com/rspeer/wordfreq) by Robyn Speer and contributors. Its data is CC BY-SA 4.0, and
  share-alike applies to the frequency values as to the rest of the content. They were computed once; the tools
  that computed them are not part of this repository.
- The review schedule (`src/domain/fsrs.ts`) is a port of the formulas of FSRS 6 from
  [py-fsrs](https://github.com/open-spaced-repetition/py-fsrs), Copyright (c) 2022 Open Spaced Repetition, MIT
  License. The full copyright and permission notice is in the header of `src/domain/fsrs.ts`.
