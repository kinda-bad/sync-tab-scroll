---
topic: multipane tab and lyrics view (feature multipane-tab-and-lyrics-view)
date: 2026-11-30
status: complete
---

# Research: Multipane Tab and Lyrics View

## Question

How should the backlogged `multipane-tab-and-lyrics-view` feature work: the
tab in one pane and a lyric sheet (lines and verses, current line
highlighted) in a second pane beside or below it? The entry's four "To
decide" items each get a concrete proposal and its alternative: layout by
screen shape, a resizable split and whether it's remembered, how it combines
with the in-tab lyrics strip and the horizontal view, and how verses are
found. Also: what it costs and which pieces already exist.

The answers come from the code on `main` (2026-11-30) in `client/src`,
`ui.md`, the shared/pipeline catalog types, and the 12 songs in the private
catalog (counts only; no lyrics or titles quoted here). Open PR #96
(line-mode ticker shows the next line) was read so the proposal doesn't
conflict with it.

## Findings

### 1. The lyric sheet already exists and mostly carries over

- `client/src/lyrics/full-lyrics-sheet.ts` (`createFullLyricsSheet(api,
  song, sheetEl)`) builds the Lyrics part's sheet: one `.lyric-line` per
  real `.lrc` line, the current one marked `.active`, gap indicators (count-in
  dots plus a drain bar) before instrumental gaps longer than a bar, `.lrc`
  times converted to tab time (`lrcToTabTime`), and a Principle X disposer.
- It depends only on an `AlphaTabApi` (`scoreLoaded`,
  `playerPositionChanged`, `isReadyForPlayback`). It isn't tied to the
  headless player. Given the visible instrument renderer's `api` and a
  different element, it works as is. `engine-lyrics.ts`'s
  `mountEngineLyrics` is where it gets mounted; the multipane case is a
  new branch there (`!isLyricsPart && multipane && song.lyricsLrc`), ahead
  of the existing `!isLyricsPart && gpLyrics` branch, which would otherwise
  mount the strip or band for any song with a GP lyric track.
- Styles live in `lyrics.css` (`.full-lyrics-view`, `.lyric-line`,
  `.gap-dot`, `.gap-drain-*`). `.full-lyrics-view` sizes itself to the whole
  viewport (`height: calc(100dvh - bar)`), so the pane needs its own
  container rule. Line styles and gap indicators carry over unchanged.

### 2. The main hazard: scrolling

- The sheet keeps the active line in view with
  `el.scrollIntoView({ block: 'center' })`. That scrolls **every**
  scrollable ancestor, the document included. It's harmless today only
  because a Lyrics-part player has no tab: App.svelte hides `.app-content`
  (`.collapsed`), so the sheet is the only thing that scrolls.
- The paged tab scrolls the **document**. alphaTab's default scroll element
  is the page, and `vertical-scroll-handler.ts` scrolls
  `api.uiFacade.getScrollContainer()`. In a split, each line change would
  scroll the page too and pull the tab away from alphaTab's row.
- So the split has to be a fixed-height box, the way the horizontal view
  already is (`styles/horizontal-view.css`: `100dvh` minus the hazard strip
  and the Bar's real height, `overflow: hidden`), with each pane its own
  scroll container:
  - The sheet scrolls only its own element (`sheetEl.scrollTo`, a computed
    offset that centers the line) instead of `scrollIntoView`. This also
    fixes a latent fragility for today's Lyrics part.
  - The paged tab pane becomes alphaTab's `player.scrollElement`. alphaTab
    reads that once at construction (the reason the horizontal view
    rebuilds the engine), so turning the multipane view on or off rebuilds
    the engine, through the same rebuild-on-`horizontal`-change check in
    `playback-engine.ts` (`state.horizontal !== horizontal` becomes a
    layout comparison). The custom vertical handler already reads the
    scroll container from the facade, so it needs no change.

### 3. Resizing the split

- alphaTab already re-wraps on a **container** resize: its
  `HtmlElementContainer` registers a `ResizeObserver` and the API re-lays
  out on the resulting `resize` event (alphaTab 1.9.0 `alphaTab.core.mjs`).
  Dragging a splitter therefore re-wraps the paged tab with no code of ours
  (Principle V). Each resize is a re-layout, though, so the drag should
  apply the new size at most once per animation frame, or on release if
  that's still too heavy on a phone.
- `tabScaleForViewportWidth` (`tab/tab-scale.ts`) picks the 1.3 phone zoom
  from the **viewport** width, once at creation. A narrow side pane on a
  desktop keeps scale 1.0, which is probably right (the pane is narrow, not
  the device). Note it, don't change it.
- The splitter needs `role="separator"`, `aria-orientation`,
  `aria-valuenow`, and arrow-key steps, with its own test
  (`ui/a11y-sweep.ct.spec.ts` checks accessible names only).
- Remembering the split is a `persisted()` preference (Principle I: one
  factory, consumers subscribe, nobody reads `localStorage`). `persisted.ts`
  has `nullableNumberCodec` but no clamped-ratio codec; a small
  `ratioCodec(min, max)` would be new.

### 4. The in-tab strip, PR #96, and the horizontal view

- The strip (`.lyrics-overlay`) is `position: fixed; left: 0; right: 0`,
  relative to the viewport. Side by side, it would run across both panes.
  Stacked, it would sit over whichever pane is at the top or bottom edge.
- PR #96 changes only the strip's line mode: it adds the next line below the
  current one, keeps one strip height for the whole song, and caps that
  height at a **third of the viewport**. That cap assumes the strip spans
  the viewport. If the strip stays on inside a tab pane, the cap would need
  to become a third of the pane. If the strip is hidden while the lyric pane
  shows, nothing in `lyrics-overlay.ts` changes, and there's nothing to
  conflict with #96.
- #96 is partly a lighter answer to the same wish ("show more lyrics at
  once"): two lines instead of one. The multipane view still differs: the
  whole song, verses, and the gap indicators.
- The horizontal view (`horizontal-view.css`) is already a stacked
  two-band layout: lyrics band on top (about a third), one long staff below.
  Side by side makes little sense there, because the staff needs the full
  width to show what's coming. On a phone in portrait the horizontal view
  already shows a "turn your phone sideways" prompt.
- Show lyrics (`lyricsVisible`) and the strip's font size are separate
  preferences. ui.md's rule for settings that can't apply: show them
  disabled with the reason, never hide them (feedback-icon-refresh-a11y-39d8
  F006).

### 5. Screen shape

- The app has two deliberate width breakpoints, both at 640px (the Menu's
  layouts, the Bar's phone trim; `ui/layout-breakpoint.ts`, ui.md Small
  Screens). Choosing side by side or stacked is a question of shape
  (aspect ratio), not width, so it's a new breakpoint and ui.md Small
  Screens should list it.
- A phone in portrait (~360×700 usable, less the Bar) has room for stacked
  panes only. At a 60/40 split the tab gets about 400px, roughly two
  rows of tab at the phone zoom. A phone in landscape (~700×330 usable) is
  too short for stacking, so it gets side by side.
- The "no horizontal scrolling, anywhere" rule holds if both panes are
  `min-width: 0` and the sheet wraps long lines (it already wraps;
  `text-align: center`).

### 6. Verses: what the catalog actually holds

Counts over the 12 catalog songs (11 with lyrics from the GP file, 1 from
lrclib):

- **Blank `.lrc` lines aren't verse breaks.** Every pipeline-built `.lrc`
  has exactly one blank line per real line (e.g. 100 timestamped lines, 50
  blank). Each blank line marks where the line before it **ends**, and the
  gap indicator reads it that way (ui.md "Gap timing indicator"; pipeline.md).
  The lrclib song has 5 blank lines for 36 real lines. No `.lrc` has
  section tags or comments. Blank lines can't find verses.
- **Gaps in seconds group lines erratically.** A test threshold (a gap of at
  least twice the song's median gap, and at least 1.5 s more than it) gave
  verse sizes such as `10, 1, 1, 12, 6, 1, 1, 12, …` for one song,
  `1, 1, 7, 1, 1, 1, 7, …` for another, a 30-line first "verse" for a third,
  and no breaks at all for a slow song where nearly every line is followed
  by a gap longer than 2 s. A plain "gap longer than N seconds" is worse:
  in slow songs it fires after almost every line, in fast ones almost never.
  Only seconds were tested. A threshold in bars (the existing
  `findLyricGaps` already measures gaps against the score's tempo and time
  signature) is untested and would face the same slow-song problem, because
  it's the rule that already puts gap indicators between ordinary lines.
- **Authored stanza breaks exist, but rarely.** In 3 of the 11 GP songs, the
  raw GP lyric text (`meta.json` `lyricsRawLine`) has blank lines between
  stanzas, and those group lines sensibly (sizes like 4/4/4/4 or 8/3/8/3).
  The pipeline throws them away: `extract-lyrics.ts` splits the raw text on
  newlines and drops empty lines (`.filter((l) => l.length > 0)`) before
  counting `lyricLineBreaks`. The other 8 GP songs and the lrclib song have
  no stanza information anywhere.
- **Index mapping caveat.** The `.lrc` is built in playback order (repeats
  unrolled), while `lyricLineBreaks` counts written lines. In the three
  songs above the stanza line counts happen to match the `.lrc`'s, but one
  song has 37 real `.lrc` lines and 36 line breaks. Verse breaks should be
  indexed by the sheet's own list, the real `.lrc` lines, not by
  `lyricLineBreaks` positions.
- A new `meta.json` field touches: the shared `CatalogSong` type, the
  server's `catalog-loader.ts` (it copies fields one by one), validation
  where it's read (Principle IX), the pipeline's keep-on-rerun rules (like
  `keepLineBreaks`), and datamodel.md / pipeline.md. If both the pipeline
  and the client compute verse breaks, that logic lives once in
  `packages/shared` (Principle VI).

### 7. Syllable highlight in the pane

- The strip highlights the sung syllable from the GP lyric track's placed
  syllables (`placeSongLyrics` → `groupPlacedIntoLines`). The sheet's lines
  come from the `.lrc`. Lining the two up per line depends on the same
  index mapping as above, and the 37-vs-36 mismatch shows it isn't always
  one to one. Line-level highlighting is enough for a first version.

### 8. Reusable pieces

| Piece | Where | Reuse |
|---|---|---|
| Lyric sheet (lines, active line, gap indicators, tab-time conversion) | `lyrics/full-lyrics-sheet.ts` | as is, plus scroll-own-element change |
| Mount point and disposer | `lyrics/engine-lyrics.ts` `mountEngineLyrics` | one new branch, ahead of the strip's |
| Engine rebuild on layout change | `playback/playback-engine.ts` (`horizontal` comparison) | widen to a layout value |
| Fixed-height two-band box | `styles/horizontal-view.css` | same sizing pattern |
| Custom scroll handler reading the facade's scroll container | `tab/vertical-scroll-handler.ts` | unchanged |
| Container-resize re-wrap | alphaTab's own `ResizeObserver` | free |
| Persisted personal settings | `preferences/persisted.ts`, `preferences.ts` | new `multipaneView` and ratio stores |
| Media-query store | `ui/layout-breakpoint.ts` `phoneLayout` | same shape for an orientation store |
| Settings › View toggle | `components/HorizontalViewSetting.svelte`, `components/settings/ViewTab.svelte` | same pattern |
| Line styles | `lyrics/lyrics.css` | as is; add verse spacing |

## Recommendation

Build it as a personal Settings › View toggle, **Lyrics beside the tab**,
default off, available to instrument parts of songs with a `.lrc`. Proposed
answers to the four open items:

1. **Layout by screen shape.** Side by side when the screen is wider than
   it is tall (tab on the left, lyrics on the right), stacked when it's
   taller than wide (tab on top, lyrics below), switching live on rotation
   with no rebuild (it's CSS: `@media (orientation: …)` on a grid inside
   the fixed-height box). A phone in portrait gets stacked panes.
   *Alternative:* side by side only at ≥640px wide, otherwise stacked
   (reuses the existing breakpoint, but a phone in landscape, ~700×330,
   would stack two very short panes).

2. **Resizable and remembered.** A draggable, keyboard-operable divider.
   The split is remembered on this device, separately for side by side and
   stacked (two clamped ratios, e.g. 25%–75%), with defaults of 60/40 tab
   to lyrics. Size changes apply at most once per frame.
   *Alternative:* fixed 60/40 with no divider (less work, about a day
   less; add the divider later if people ask).

3. **Strip and horizontal view.** While the lyric pane is shown, the in-tab
   strip is hidden. Its Settings › Lyrics controls show disabled, with the
   reason "Lyrics are in their own pane". This leaves `lyrics-overlay.ts`
   untouched, so it can't conflict with PR #96. In the horizontal view the
   pane is always **stacked**: the lyric sheet replaces the lyrics band
   above the one-line staff; the portrait rotate prompt stays as it is.
   For a Lyrics-part player the setting does nothing (they already see the
   sheet), and for a song with no `.lrc` it shows disabled with a reason.
   *Alternative for the strip:* keep it, confined to the tab pane. That
   needs the strip moved from viewport-fixed to pane-relative, and #96's
   "a third of the viewport" cap to become a third of the pane, so it
   should wait until #96 lands. *Alternative for the horizontal view:*
   don't offer the pane there at all (the band already shows lyrics).

4. **Verses.** Hand-set verse starts in `meta.json`, as indexes into the
   `.lrc`'s real lines (the sheet's own list, repeats unrolled), e.g.
   `lyricVerseStarts: [0, 4, 8, …]`. The pipeline fills it automatically
   from the blank lines authors left in the GP lyric text where it can
   (3 songs today), and keeps a hand-set value on a re-run while it still
   fits, like `lyricLineBreaks`. Songs without it show a plain list with
   the existing gap indicators, no verse spacing. Verse spacing is a margin
   above each verse's first line.
   *Alternative:* find verses from timing gaps measured in bars, with no
   new field. No setup, but the seconds-based test above grouped lines
   badly in most songs, and the bar-based version is untested.

**Not in the first version:** syllable highlighting within the pane's
current line (needs the `.lrc`-line-to-GP-line mapping, which isn't always
one to one), and lyrics from the GP lyric track for songs without a `.lrc`.

**Effort** (one person, with tests at the project's usual depth):

- Layout box, panes, engine rebuild on toggle, the sheet's own-element
  scroll, the setting, ui.md: about 2 days.
- Divider with keyboard support and remembered ratios: about 1 day.
- Strip hidden and disabled-with-reason states, horizontal-view stacking:
  about half a day.
- Verse starts (shared type, loader validation, pipeline fill and keep,
  datamodel.md/pipeline.md, client spacing, catalog backfill for 3 songs):
  about 1.5 days, plus hand-setting the other songs' verses in the catalog
  (minutes per song, done by someone who knows them).

About 5 days in all; about 2.5 without the divider and verses.

**Route:** `/ardd-refine ui.md` (the multipane layout, the new screen-shape
breakpoint under Small Screens, the strip interaction) and, if verse starts
are chosen, `/ardd-refine datamodel.md` and `pipeline.md`, then
`/ardd-plan multipane-tab-and-lyrics-view`. Verses can be a second phase:
the panes are useful without them.

## Rejected Alternatives

- **Blank `.lrc` lines as verse breaks.** They're line-end timestamps,
  one per line, in every pipeline-built `.lrc` (Findings 6).
- **A gap in seconds as the verse rule.** Erratic groupings across the
  catalog: many one-line verses, very long verses, or none (Findings 6).
- **Mounting the existing `.full-lyrics-view` element beside the tab
  unchanged.** Its `scrollIntoView` would scroll the page and fight
  alphaTab's own tab scrolling (Findings 2).
- **A second alphaTab instance for the pane.** The sheet already runs off
  the visible renderer's events; a second instance would be a second
  clock and an extra synth load.
- **Using alphaTab's own lyric rendering for the pane.** ui.md already
  rejects it for the Lyrics part: alphaTab lays lyrics out bar by bar in
  the score grid, not as a readable sheet.
- **Side by side in the horizontal view.** The one-line staff needs the
  full width to show what's coming.

## Open Questions

- Which split by screen shape (Recommendation 1)?
- A divider with remembered sizes, or a fixed split first (Recommendation 2)?
- Hide the strip while the pane shows, or keep it in the tab pane after #96
  lands; and offer the pane in the horizontal view or not (Recommendation 3)?
- Hand-set verse starts in `meta.json`, or a timing rule (Recommendation 4)?
  If hand-set: who sets them for the songs whose GP text has no stanza
  breaks?
- Default split ratio (60/40 is a guess to tune live).
