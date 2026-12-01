# Own word sets

Put your own word set files here, one JSON file per set, in the format of
[`docs/SET_FORMAT.md`](../docs/SET_FORMAT.md).

`make` copies every `sets/*.json` unchanged to `dist/deu-trainer/sets/`, so they are served next to the app.
Add one in the app under Settings → Word sets → From a link, with the relative address `sets/<file>.json` (or
the full address). After you change a file here, run `make` and press "Resync" in the app.

`make check-sets` runs the app's own check on every file here; `make` warns about a file that fails it.
These files are not part of the app: they are not cached for offline use and do not change its version.
