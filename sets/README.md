# Own word sets

Put your own set files here, one JSON file per set. The format is in [`docs/SET_FORMAT.md`](../docs/SET_FORMAT.md).

`make` copies every `sets/*.json` unchanged to `dist/deu-trainer/sets/`, so the files are served next to the app.
To add one, open Settings → Word sets → Sets and groups → Add a set → From a link, and enter the relative address
`sets/<file>.json` or the full address. After you change a file here, run `make` and press "Resync from the link"
in the app.

`make check-sets` runs the app's own check on every file here, and `make` warns about a file that fails it. These
files are not part of the app: they are not cached for offline use and do not change its version.

A push to `main` that changes only `sets/` or `data/lessons/` is checked but not deployed. The app gets the lessons
set from GitHub with Resync, and the copy under `/deu-trainer/sets/` on the site is only as new as the last deploy.
