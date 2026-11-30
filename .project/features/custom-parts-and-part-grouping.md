---
slug: custom-parts-and-part-grouping
status: backlogged
logged: 2026-11-30
---

Band members can add their own versions of a song's parts, and the Song &
part picker groups parts so the ones people actually play come first
(user, 2026-11-30).

**Why.** A band member wants their coding agent to adjust a song's tab to how
the band plays it. Rather than edit the original guitar parts, they add new
parts: one per player (for example, one for each of the band's two
guitarists). The original parts stay as they were, for reference.

How to add a custom part today, before any of this is built, is in
`docs/custom-parts.md`.

## Decisions (user, 2026-11-30)

- **Custom parts are new parts.** They never change an existing part.
- **Custom parts are marked as custom**, in the catalog and in the picker.
  The picker shows the part's own name with a small **Custom** badge beside
  it.
- **A custom part can be any instrument.** It moves the original parts *of
  its own instrument* into the collapsed section: a custom guitar part
  collapses the original guitar parts, and a custom bass part collapses the
  original bass part.
- **Parts that aren't guitar, bass, vocals or drums** (keys, piano,
  tambourine, synth and so on) go into the collapsed section, **in every
  song**, whether or not it has custom parts.
- **Synth audio: custom parts play, and the originals they replace are
  muted by default.** In a song with custom parts for an instrument, the
  custom parts play and that instrument's original parts start muted ("by
  default, a track with custom parts for an instrument should play those and
  mute the originals"). Every part can still be muted or unmuted on its own
  ("each track should still be indivudally controllable"), as in Settings ›
  Audio today.
- Scope: this entry and the docs first; build later.

## Settled while writing this up (guesses, each with its alternative)

- **Where a custom part lives: a new track added to the end of the song's
  existing `.gp` file.** A part is identified by its track's index
  (`CatalogPart.trackIndex`, which `Participant.selectedPart`, hand-set part
  names and personal mute preferences all key on), so original tracks are
  never inserted, reordered, renamed or deleted. Tracks in one `.gp` share
  its bars, so the song's sync points, start and early-stop markers, and
  lyrics stay valid. `tools/catalog-patches/gp-add-vocal-track.py` already
  appends tracks this way. Alternative: one extra `.gp` file per custom part,
  which the app can't load today (one multi-track file per song,
  `CatalogSong.gpFilePath`).
- **The marker lives on the part in `meta.json`**, with two new optional
  fields on `CatalogPart`:
  - `custom`: `{ "for": "<player>" }` on a custom part, naming who it's for.
    Absent on original parts.
  - `role`: one of `guitar`, `bass`, `vocals`, `drums`, `other`.
  Alternative: a naming convention in the track name, which is fragile and
  is reshaped by the part-name display rule (ui.md).
- **The collapsed section's heading:** "Original parts" when the song has
  custom parts (as the user named it), otherwise "Other parts". It starts
  collapsed, and is expanded when the participant's current part is in it.
  Alternative: always "Original parts".
- **Lyrics stays where it is**, at the end of the open list.
- **A participant's own mute setting wins over the default**: once someone
  has muted or unmuted a part themselves (the stored `trackMute`
  preference), that choice is kept, and the default applies only to parts
  they haven't set. Alternative: reapply the default every time the song
  loads.
- **The default is applied in the app, not written into the `.gp`**, so the
  original tracks stay exactly as they were. Alternative: set the original
  tracks' mute flag in the file, which would change original tracks.

## What changes when this is built

- **Pipeline (`mergeMeta`, `packages/pipeline/src/catalog.ts`).** Today a
  re-run rebuilds `parts` from the `.gp` and keeps only each part's
  `instrumentName`, so `custom` and `role` would be dropped. It must keep
  every hand-set field of a part whose track is unchanged. Seven songs'
  `meta.json` files have no `trackNames` yet, and for those, adding a track
  changes the track count, so a re-run also resets their hand-set part
  names; record `trackNames` for them first.
- **Detecting `role` for original parts**, at extract time, kept when set
  by hand. Names alone are unreliable (real track names include
  "Synth Drums", "Tambourine", "Keyboards I", "Extra Guitar"). alphaTab's
  score gives each track's percussion flag (drums) and General MIDI program
  (guitar vs bass vs others); vocals need the name, the lyrics track, or a
  hand-set value.
- **Specs**: `datamodel.md` (`CatalogPart.custom`, `CatalogPart.role`),
  `pipeline.md` (the merge rule, append-only custom tracks), `ui.md` (Song &
  part grouping, the badge, the collapsed section), and the participant
  list and Settings › Audio, which also list parts.

## To decide

- Whether the participant list and Settings › Audio group parts the same
  way as the picker.
- How the host's view of other people's parts shows a custom part (the
  badge, or "for <player>").
- Whether vocal tracks added from recordings (`gp-add-vocal-track.py`) count
  as original parts. They aren't from the source tab, but they aren't a
  band member's version either.
- Whether a custom part can be marked as the default for its player, so
  their picker preselects it.
- The one song whose `.gp` is in the older Guitar Pro 5 binary format
  can't take an appended track with the XML tools; it needs re-saving as a
  `.gp` (Guitar Pro 7 or later) first, which may renumber or rename its
  tracks.

Related: `participant-selected-part`, `multiple-vocal-parts`,
`part-mute-toggle`, `solo-mute-button-per-part`.
