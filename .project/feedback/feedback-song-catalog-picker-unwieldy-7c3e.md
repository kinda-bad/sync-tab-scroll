---
status: planned      # done directly 2026-11-28 (branch feat/song-picker-search-and-collapse), no plan file
created: 2026-11-28
plan: null
---

# Feedback

The song catalog in the "Song & part" modal (`client/src/components/SongPartModal.svelte`)
is getting unwieldy as songs and catalogues grow (user, 2026-11-28).

## Bugs
- [x] F001 The catalogue section headings are unevenly spaced. Likely cause, from a
  code read: each grouped heading is a `.section-label` wrapped alone in a
  `div.catalogue-header`, so `.section-label:first-child { margin-top: 0 }` matches
  every grouped heading, not just the first one in the modal. The gap above a heading
  then comes from whatever precedes it, not from the label's own margin. The
  single-catalogue "Catalog" label isn't wrapped and behaves differently again.
  Every heading should get the same space above and below, with only the first one
  in the modal flush to the top. [artifacts: ui]

## UX
- [x] F002 Catalogue sections should be collapsible. Each catalogue heading toggles
  its song list. To settle at plan time: whether sections start expanded, whether the
  collapsed state is remembered (per device), and whether a lone ungrouped catalog
  gets a toggle at all. A native `<details>`/`<summary>` may be enough before building
  anything custom (constitution Principle V). [artifacts: ui]
- [x] F003 Add a search box above the catalog that hides songs whose title or artist
  doesn't match. To settle at plan time: matching rules (case-insensitive substring is
  the obvious start; also ignoring accents and punctuation, e.g. "Do I Wanna Know?"),
  whether a catalogue heading with no matches is hidden, whether a search expands
  collapsed sections that have matches, and the empty state ("No songs match").
  It should be available to non-hosts too, since everyone can browse the list.
  [artifacts: ui]
- [x] F004 Drop the per-song "Select" button: the whole song row should be tappable to
  select that song (user, 2026-11-28). Today each row in the catalog is a `ListRow`
  with a host-only ghost "Select" `Button`. The row itself needs to be a real button
  (or contain one spanning it), with the song name as its accessible name, keyboard
  focus and a hover/pressed state, so this isn't only a click handler on an `<li>`.
  Non-hosts can't pick a song, so for them rows stay plain, non-interactive text.
  The "Your part" list gets the same treatment (user, 2026-11-28): drop its
  "Select" buttons and make each part row tappable to pick that part. The part you
  have selected is shown by highlighting the whole row, and that row isn't
  clickable (`aria-current` or `aria-pressed` so assistive tech hears it as
  selected, and `disabled` or no button at all on it). This includes the Lyrics row;
  when the song has no `.lrc`, that row is shown disabled as today.
  [artifacts: ui]
