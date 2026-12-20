# Deutsch Trainer

An offline phone app for learning German words, for Russian speakers. You open it in a browser, add it to the home
screen, and it works without a connection. There is no server and no account: your progress stays on your device.

Try it at https://deu.artsiomkaval.com/

I'm learning German with a teacher. The app is not a course. It covers the gaps after a lesson and gives me more
practice where I'm weak at the current stage. A feature appears when I meet a new learning need: verb forms, articles,
the past tense, speaking for the A1 exam. It is generic enough for others to use, but my own needs decide what gets
built.

<p>
  <img src="docs/images/letters.webp" width="260" alt="A letters exercise: the article picked and the word built from letters, with the wrong letters in red and the right answer on the sheet">
  <img src="docs/images/exercise.webp" width="260" alt="A gap exercise: a German sentence with the word filled in, its Russian translation and the answer sheet">
  <img src="docs/images/speaking.webp" width="260" alt="Speaking practice: the AI's check of a question, with a more natural version and the mistakes explained in Russian">
</p>

## What it does

- About 2,000 German words in two built-in sets, with Russian translations and example sentences. You can add your own
  sets.
- Seven kinds of exercise of rising difficulty, and a review schedule where the rest of a word grows with every right
  answer.
- Verbs with their forms, past tense cards, sentence cards, drills by topic, and speaking practice checked by an AI.
- Statistics, a Russian or English interface, a light and a dark theme.

The rules are in [`docs/design/DESIGN.md`](docs/design/DESIGN.md).

## Goals

### Zero running costs

The app is static files on a Cloudflare Worker's free tier, built and deployed by GitHub Actions in a public
repository. There is no backend. The AI speaking practice calls a model's free tier from the browser, with your own
key. The only thing I pay for is the AI subscription I have anyway.

### Little to maintain

There is no server to patch or watch, and Svelte is the only runtime dependency. Updates come as a PR or two a week,
and I merge them when I have a minute.

### Little of my time

I'd rather spend it on German. I spent time up front on the development environment, the automated checks and the
deploy pipeline. So now a small change takes a few minutes of my attention, often right from my phone. I tell an
agent what I ran into while practicing, and it does the rest: the change, the checks and the deploy. Agents write
most of the code.

### Quick and safe changes

The learning needs change, so the app has to take changes without me watching each one. This is what makes that
reasonable:

- [`AGENTS.md`](AGENTS.md) has the layout, the rules and who does what, so an agent starts from the repository and not
  from my explanation.
- The design documents are the specification. Code comments and tests point at their sections, and a change starts
  from the design, not from the code.
- The code is in layers that ESLint enforces. The learning rules are pure modules with unit tests, so a change in one
  place does not leak into another.
- The review schedule is checked against test vectors made by the reference Python implementation of FSRS 6.
- `make check` runs lint, types, unit tests and the data validators, before every commit and again in CI.
- A browser test clicks through every screen, light and dark, takes screenshots and runs an accessibility audit. The
  screenshots are how a change is seen without a phone in hand.
- An upgrade test installs the app phones run, updates it to the new build and checks that stored progress is
  unchanged. Losing progress is the failure I mind most.
- A change to progress, the schedule, keys or the service worker gets a second agent that did not write it, which
  reads the whole diff and tries to break it ([`REVIEW.md`](docs/design/REVIEW.md)).
- CI deploys only from `main`, which can't be force-pushed or deleted. Other branches only check. The deploy
  credentials are visible to the last step of one job, and the actions are pinned by commit.

None of it guarantees the code stays tidy. It makes the common mistakes fail in CI and not on my phone.

### Offline, and my progress stays

The service worker caches the whole app, so everything works without a connection except the AI practice, which needs
the Internet. Progress is saved on the device after every answer. A backup file in Settings moves it to another
device, and an import is checked strictly before it is applied.

## Your own words

A set is one JSON file with a title and words, and optionally groups. Add it under Settings → Word sets, from a file
or from a link. The format is in [`docs/SET_FORMAT.md`](docs/SET_FORMAT.md). Files in `sets/` are served next to the
app, see [`sets/README.md`](sets/README.md).

## Develop

```sh
make setup   # once: npm ci and uv sync
make         # build the app into dist/
make check   # lint, types, unit tests and data validators; run before every commit
make help    # every target
```

[`AGENTS.md`](AGENTS.md) has the tools you need, the commands, and the rules for changing the code. A push to `main`
checks, builds and deploys; a push to any other branch only checks.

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
