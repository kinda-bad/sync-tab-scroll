# Custom parts

A **custom part** is a band member's own version of a part: the guitar part
the way they actually play it, for example. It is added **next to** the
song's original parts, never in place of them, and is marked as custom so the
app can tell the two apart.

This page is the procedure for adding one, written so a person or a coding
agent can follow it. The app doesn't do anything special with custom parts
yet: they show up in the Song & part picker as an ordinary part. Grouping
them, the **Custom** badge and collapsing the original parts are planned in
`.project/features/custom-parts-and-part-grouping.md`, which also lists what
is still undecided.

## The rules

1. **Add a new track to the end of the song's `.gp` file. Never change,
   reorder, rename or delete an existing track.** Each part is identified
   by its track's position (`trackIndex`). Participants' selected parts,
   hand-set part names and personal mute settings all point at those
   positions, so moving a track breaks them.
2. **One custom part per player**, named after them, such as
   `Alex (Guitar)` or `Sam (Bass)`. Use the same "Name (Instrument)" shape as
   the original parts.
3. **Mark it in the song's `meta.json`** (below). Without the marker it
   looks like an original part.
4. **Keep the song's bars as they are.** Every track in a `.gp` shares the
   same bars, so adding, removing or reordering bars would break the
   original parts, the recording sync points, the start and early-stop
   markers and the lyrics. Change only what's inside the new track's bars.
5. **Record it** in the catalog repo's `CUSTOM-PARTS.md`.

## Where the files are

Song files live in the private catalog repo (`kinda-bad/sts-catalog`),
checked out at `catalog/` inside this repo. Each song has its own folder,
`catalog/<catalogue>/<song>/` (one older song sits directly in `catalog/`),
holding:

- the `.gp` file (Guitar Pro tab, every part as one track),
- `meta.json` (the part list the app shows, plus sync points and other
  settings),
- `lyrics.lrc`.

Parts appear in the app from `meta.json`'s `parts` list, not from the `.gp`
directly. A track in the `.gp` with no entry in `parts` can't be picked.

## Steps

### 1. Check the file format

A `.gp` file (Guitar Pro 7 or later) is a zip archive with the score in
`Content/score.gpif` (XML). Check with `file <song>.gp`: it should say "Zip
archive data". A file that isn't a zip is an older Guitar Pro format and
can't be edited this way: stop and ask the catalog's owner. Re-saving it in
a newer format may renumber its tracks.

### 2. Add the track

The simplest start is a copy of the original part you're adapting, appended
as a new track, which you then edit. In `score.gpif`:

- Add a `<Track>` to `<Tracks>`, with the next free track id and the new
  name. Copy the original track's instrument, sound, staff and tuning
  settings.
- Add its id to the end of `<MasterTrack><Tracks>`.
- For **every** `<MasterBar>`, add one new `<Bar>` id to the end of its
  `<Bars>` list, in the same order as the other tracks.
- Give every new `<Bar>`, `<Voice>`, `<Beat>`, `<Note>` and `<Rhythm>` an
  id above the current highest of its kind. Never reuse or change an
  existing id.
- Each voice's beats must add up to its bar's length.

`tools/catalog-patches/gp-add-vocal-track.py` appends a track this way
(it builds a vocal track from scratch rather than copying one). Read it as a
worked example of the id handling and the zip rewrite.

Write the zip back **entry by entry, in the same order and with the same
compression**, changing nothing but `Content/score.gpif`. Don't re-zip the
folder with a desktop tool: on a Mac that adds `._*` entries.

Check that only additions were made. From `catalog/` (the catalog repo),
with `f` set to the `.gp` file's path relative to it:

```sh
diff <(git show HEAD:"$f" | bsdtar -xOf - Content/score.gpif) \
     <(bsdtar -xOf "$f" Content/score.gpif)
```

Every difference should be added lines (`>`), or a `<Tracks>`/`<Bars>`
list that only grew at its end (shown as a `<` line and a `>` line).

### 3. Add the part to `meta.json`

Append an entry to `parts`. `trackIndex` is the new track's position,
counting from 0, which is the number of tracks before it:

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

If `meta.json` has a `trackNames` list, append the new track's name to it
too. Leave every other field alone.

### 4. Check it in the app

Run the app locally (`README.md`), open the song, and pick the new part.
Until the Custom badge exists, the picker shows it like any other part: the
instrument, numbered when the song has others of the same kind ("Guitar 3"),
with the player's name beneath it.
Its tab should show for the whole song, and every original part should look
and sound exactly as before. Today the synth plays every track, so with the copy in
place the adapted instrument plays twice: mute the original in Settings ›
Audio while checking. Once the feature is built, a song's custom parts play
and the original parts of the same instrument start muted, with every part
still mutable on its own. Don't mute tracks inside the `.gp` to get this.

### 5. Commit, and get it deployed

Commit the `.gp`, `meta.json` and `CUSTOM-PARTS.md` changes in the catalog
repo and push. **Pushing doesn't update the live app**: the app's operator
uploads the changed files to the server and restarts it, because the server
reads `meta.json` only at startup. Ask them when it's ready.

## Things that undo a custom part

- **Re-running `extract-lyrics` on the song.** The pipeline rebuilds
  `parts` from the `.gp` and today keeps only each part's name, so `custom`
  and `role` are dropped, and in a `meta.json` with no `trackNames`, the
  changed track count also resets hand-set part names. Until the pipeline
  keeps these fields (planned), don't re-run it on a song with custom parts;
  if it has to be re-run, restore the dropped fields from git afterwards.
- **Re-uploading the song in the app.** An upload replaces the song's
  folder wholesale, custom tracks and all.
- **Replacing the `.gp` with a fresh download.** Reapply the custom tracks
  from git, along with the patches in `docs/catalog-patches.md`.

Custom parts are not patches: they don't go in `docs/catalog-patches.md`,
which records corrections to a song's original tracks.
