# Custom parts

A **custom part** is a band member's own version of a part: the guitar part
the way they actually play it, for example. It is added **next to** the
song's original parts, never in place of them, and is marked as custom so the
app can tell the two apart.

This page is the procedure for adding and editing one, written so a person
or a coding agent can follow it. Agents are expected to do the editing,
directly in the tab's XML, from the player's description of what they play.

A custom part shows up in the Song & part picker as an ordinary part. The
original parts it replaces can be marked `unused` (step 4), which collapses
them in the picker and mutes them by default. Grouping custom parts and the
**Custom** badge are planned in
`.project/features/custom-parts-and-part-grouping.md`.

## The rules

1. **Add a new track to the end of the song's `.gp` file. Never change,
   reorder, rename or delete an existing track.** Each part is identified
   by its track's position (`trackIndex`). Participants' selected parts,
   hand-set part names and personal mute settings all point at those
   positions, so moving a track breaks them.
2. **One custom part per player per song**, named `Name (Instrument)`, such
   as `Alex (Guitar)` or `Sam (Bass)`. Use exactly that name in all three
   places: the `.gp` track, `instrumentName` and `trackNames` in
   `meta.json`. (Original tracks are named differently inside the `.gp`,
   for example `Name | Gear | Role`. Don't copy that style.)
3. **Mark it in the song's `meta.json`** (step 4). Without the marker it
   looks like an original part.
4. **Keep the song's bars as they are.** Every track in a `.gp` shares the
   same bars, so adding, removing or reordering bars, or changing a time
   signature, repeat or tempo, would break the original parts, the
   recording sync points, the start and early-stop markers and the lyrics.
   Change only what's inside the custom track's own bars.
5. **Don't mute tracks inside the `.gp`.** The app will handle which parts
   play (planned).
6. **Record it** in the catalog repo's `CUSTOM-PARTS.md`.

## Where the files are

Song files live in the private catalog repo (`kinda-bad/sts-catalog`),
checked out at `catalog/` inside this repo. Each song has its own folder,
`catalog/<catalogue>/<song>/` (one older song sits directly in `catalog/`),
holding:

- the `.gp` file (Guitar Pro tab, every part as one track),
- `meta.json` (the part list the app shows, plus sync points and other
  settings),
- `lyrics.lrc`.

Files ending in `.bak…` are local backups that git ignores; leave them.

Parts appear in the app from `meta.json`'s `parts` list, not from the `.gp`
directly. A track in the `.gp` with no entry in `parts` can't be picked.

The tools below live in this repo. Run them from its root, after
`pnpm install` and `pnpm build` (`README.md`, Getting Started). Python
scripts need only Python 3.9 or later.

## Adding a custom part

### 1. Ask the player first

- **Which original part theirs is based on.** A song often has several
  parts for one instrument (Creep has a lead and two rhythm guitars). List
  them with `jq -r '.parts[] | "\(.trackIndex)  \(.instrumentName)"'
  <song>/meta.json`, and have the player pick one.
- **The name to show**, and the instrument (`role`, step 4).
- **What they play differently**, unless they'd rather describe it later.

### 2. Check the file format and start clean

`file <song>.gp` should say "Zip archive data" (Guitar Pro 7 or later). A
file that isn't a zip is an older Guitar Pro format that can't be edited
this way: stop and ask the catalog's owner. Then `git status` in the
catalog repo should show no changes to the song's files, so the checks
below compare against what's committed.

### 3. Copy the original track

```sh
python3 -I tools/catalog-patches/gp-copy-track.py \
  "<song>.gp" <source track index> "Alex (Guitar)" "<song>.gp"
```

This appends a copy of the chosen track, with the new name, as the last
track, and prints its track index and the `meta.json` entry to add. The copy
has its own bars, beats and notes throughout. That matters: Guitar Pro
stores identical bars once and reuses them, so in the original, one beat
can appear in dozens of places. The copy never shares, so editing one bar
of it changes only that bar.

Then check that the original tracks and the song's bars are untouched:

```sh
git -C catalog show "HEAD:<song path relative to catalog>/<song>.gp" > /tmp/before.gp
packages/pipeline/node_modules/.bin/tsx tools/catalog-patches/gp-compare-tracks.ts \
  /tmp/before.gp "<song>.gp"
```

Every original track should say `ok`, and the new one `added`. The script
exits non-zero otherwise.

### 4. Add the part to `meta.json`

Append the printed entry to `parts`, with `custom.for` and `role` filled
in:

```json
{
  "instrumentName": "Alex (Guitar)",
  "trackIndex": 7,
  "custom": { "for": "Alex" },
  "role": "guitar"
}
```

- `custom.for`: who the part is for.
- `role`: `guitar`, `bass`, `vocals`, `drums` or `other`.

If `meta.json` has a `trackNames` list, append the same name to it. Leave
every other field alone, except `unused` (below).

**Mark the parts the band won't play** with `"unused": true` on their
`parts` entries, for example the original parts a custom part replaces:

```json
{ "instrumentName": "Johnny Hickman (Lead Guitar)", "trackIndex": 0, "unused": true }
```

The picker then lists them in a collapsed "Not played by the band" section
at the bottom, and Settings › Audio lists them last and starts them muted,
so the synth sounds like the band's arrangement. Each player can still
pick, mute or unmute any of them. Keep them in `parts` rather than deleting
their entries: a track that isn't in `parts` still plays, and nobody can
mute it. Don't add custom parts to this repo's
`docs/catalog-part-names.json`: this repo is public, and that list is for
original parts.

### 5. Check it in the app

Run the app locally (`README.md`, Getting Started: `pnpm install`,
`pnpm build`, copy both `.env.example` files to `.env`, `pnpm dev`, then
open http://localhost:6100). Songs in private catalogues need an activation
key; locally, set `DEV_UNLOCK_ALL_CATALOGUES=true` in `server/.env` instead.

Open the song and pick the new part. Its tab should show for the whole song.
Until the Custom badge exists, the picker shows it like any other part: the
instrument, numbered when the song has others of the same kind
("Guitar 3"), with the player's name beneath it. Today the synth plays
every track, so the copied part plays twice: mute the original in
Settings › Audio while listening.

### 6. Record, commit and push

Add a row to the catalog repo's `CUSTOM-PARTS.md`. Commit the `.gp`,
`meta.json` and `CUSTOM-PARTS.md` changes in the catalog repo and push.
Pushing straight to `main` is fine; open a pull request instead when you
want a review. **A push to `main` updates the live app by itself** within a
minute or so, with no restart (`infrastructure.md`, "Catalog Sync"). A
session that already has the song selected keeps the old part list until
the host switches to another song and back (or a new session starts). A heads-up that something was pushed helps, but
isn't required.

## Editing a custom part

Edit only the custom track's own elements in `Content/score.gpif` inside
the `.gp` zip. Write the zip back **entry by entry, in the same order and
with the same compression**, changing nothing but `score.gpif`, as the
scripts in `tools/catalog-patches/` do. Don't re-zip the folder with a
desktop tool: on a Mac that adds `._*` entries.

How the XML fits together:

- `<MasterBars>` has one `<MasterBar>` per bar of the song. Its `<Bars>`
  list holds one bar id per track, in track order, so the custom track's
  bar in song bar *n* is the last id (the `trackIndex`-th) of the *n*-th
  `<MasterBar>`.
- A `<Bar>` lists its `<Voices>` (`-1` is an unused voice). A `<Voice>`
  lists its `<Beats>` in order. A `<Beat>` has a `<Rhythm ref>` (its
  length) and lists its `<Notes>`; a beat with no notes is a rest.
- A `<Note>` has, among its properties, `String` (0 is the lowest string)
  and `Fret`, plus `Midi`, `ConcertPitch` and `TransposedPitch`. **When you
  change a string or fret, update all of them to match**: `Midi` is the
  string's tuning pitch (the track's `Tuning` property, lowest string
  first) plus the fret; `ConcertPitch` is that note's name, with `Step`
  (C–B), `Accidental` (`#` or empty; sharps, not flats) and `Octave`
  (`Midi` ÷ 12, rounded down); `TransposedPitch` keeps whatever difference
  it had from `ConcertPitch` in the note you started from.
- To add a note, beat or voice, give it a new id above the current highest
  of its kind. To change a note's length, point its beat at a `<Rhythm>`
  with the right `<NoteValue>` and dots (reuse one that exists, or add one). The
  beats in each voice must still add up to the bar's time signature.

After each round of edits, check the originals again, naming the custom
track as allowed to change:

```sh
packages/pipeline/node_modules/.bin/tsx tools/catalog-patches/gp-compare-tracks.ts \
  /tmp/before.gp "<song>.gp" <custom track index>
```

Then look at it in the app (step 5), update the part's row in
`CUSTOM-PARTS.md`, and commit and push.

### If someone edits in Guitar Pro instead

Guitar Pro re-saves the whole file and renumbers its internal ids, so the
XML will differ throughout. That's fine as long as nothing but the custom
part changed:

- Edit only the custom track. Don't add, delete, move or rename tracks,
  and don't change bars, time signatures, repeats or tempo.
- Save as a `.gp` file (Guitar Pro 7 or later format), with the same file
  name.
- Run `gp-compare-tracks.ts` against the committed file, with the custom
  track's index, as above. It compares the score as the app reads it, so it
  works on a Guitar Pro save, and it fails if any original track or the
  song's bars changed.
- Say in the commit message and the `CUSTOM-PARTS.md` row that Guitar Pro
  saved the file.

## Things that undo a custom part

- **Re-running `extract-lyrics` on the song.** The pipeline rebuilds
  `parts` from the `.gp` and today keeps only each part's name, so `custom`,
  `role` and `unused` are dropped, and in a `meta.json` with no `trackNames`, the
  changed track count also resets hand-set part names. Until the pipeline
  keeps these fields (planned), don't re-run it on a song with custom parts;
  if it has to be re-run, restore the dropped fields from git afterwards.
- **Re-uploading the song in the app.** An upload replaces the song's
  folder wholesale, custom tracks and all.
- **Replacing the `.gp` with a fresh download.** Reapply the custom tracks
  from git, along with the patches in `docs/catalog-patches.md`.

Custom parts are not patches: they don't go in `docs/catalog-patches.md`,
which records corrections to a song's original tracks.
