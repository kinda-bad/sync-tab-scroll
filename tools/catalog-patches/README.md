# Catalog patch scripts

Operator tools for hand-patching a song's `.gp` file and `lyrics.lrc`
before or after running the pipeline. They aren't part of the app, the
pipeline or CI. `docs/catalog-patches.md` records every patch applied to the
catalog and the exact commands that reapply it. Each script has a usage
docstring or header comment at the top: read it before running.

To add or edit a band member's custom part, follow `docs/custom-parts.md`,
which uses `gp-copy-track.py` and `gp-compare-tracks.ts`.

## Requirements

- **Python scripts** (`*.py`) need Python 3.9 or later and use only the
  standard library, except `vocal-align.py`. Run them isolated,
  `python3 -I <script> ...`, as the recipes do.
- **`vocal-align.py`** needs the alignment venv described in
  `tools/timing/README.md` (Python 3.11 with torch/torchaudio 2.8, numpy),
  plus `librosa` and `pyphen`, and a Demucs vocal stem of the recording.
- **`gp-compare-tracks.ts`** imports alphaTab; run it the same way as
  `rebuild-lrc.ts` below (after `pnpm build`, with the pipeline's `tsx`).
- **`rebuild-lrc.ts`** imports the pipeline through its package entry
  (`@sync-tab-scroll/pipeline`, a root dev dependency), which resolves to the
  built `dist/`. Run `pnpm install` and `pnpm build` first, then run it with
  the pipeline's `tsx` from the repo root:
  `packages/pipeline/node_modules/.bin/tsx tools/catalog-patches/rebuild-lrc.ts <args>`.
- **`sweetness-build-raw-line.mjs`** needs only Node (the repo's Node 24).

## Scripts

| Script | What it does |
|--------|--------------|
| `gp-replace-raw-line.py` | Replaces a track's raw lyric line (its first `<Lyrics><Line><Text>` CDATA) in a `.gp` file. Refuses unless the current text equals an expected file (`/dev/null` for an empty line). |
| `gp-set-lyric-line.py` | Sets one of a track's other lyric lines (text and start bar), e.g. a per-pass line. Same expected-text guard. |
| `gp-add-vocal-track.py` | Appends a vocal track (notes plus a raw lyric line) to a `.gp` file, for songs whose tab has no vocal part. Input comes from `vocal-place.py`. |
| `gp-copy-track.py` | Appends a copy of one track as a new last track with a new name, the start of a custom part (`docs/custom-parts.md`). The copy shares no bars, beats or notes with the original, so editing it never changes another bar or track. |
| `gp-compare-tracks.ts` | Checks a `.gp` edit: every original track and the song's bars are unchanged as alphaTab reads them, except tracks named as allowed to change; lists added tracks. Works on files saved by Guitar Pro too. Run with the pipeline's `tsx`, like `rebuild-lrc.ts`. |
| `vocal-align.py` | Finds where each lyric syllable is sung in a recording's vocal stem, and at what pitch (wav2vec2 forced alignment plus pYIN). |
| `vocal-place.py` | Turns `vocal-align.py`'s syllables into vocal-track notes on the tab's grid, plus the matching raw lyric line. |
| `rebuild-lrc.ts` | Rebuilds a song's `lyrics.lrc` from its own `.gp`, `meta.json` and current line texts with a given `lyricLineBreaks`, using the pipeline's functions, without querying lrclib. |
| `lrc-shift.py` | Shifts every timestamp in an `.lrc` file by a fixed offset, in place. |
| `sweetness-build-raw-line.mjs` | Builds the raw lyric line for Jimmy Eat World's "Sweetness" from the song's original lrclib LRC. Write it into the `.gp` with `gp-replace-raw-line.py` (`docs/catalog-patches.md`). |

All `.gp` writers rewrite the zip entry by entry, in the same order and with
the same compression, so no macOS AppleDouble `._*` entries appear, and change
nothing in `score.gpif` but the targeted element.
