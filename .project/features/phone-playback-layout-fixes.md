---
slug: phone-playback-layout-fixes
status: implemented
logged: 2026-11-27
---

Three layout problems in the Playback view at phone width (390 px, the
iPhone 14/15 size), seen in screenshots on 2026-11-27 in both Riot and
Mono, so they come from the app, not from a theme:

1. **The bar overflows.** Its buttons don't fit on one row: the check
   (ready) button wraps to a second row, and the last button on the first
   row is cut off at the right edge. The page itself doesn't scroll
   sideways, so the bar is clipping its own contents. The bar should fit
   every control at 360 px and up, e.g. by shrinking buttons, dropping
   labels or moving less-used controls into an overflow menu.
   **Done 2026-11-28** (`menu-consolidation`): the Bar is Song & part · Menu ·
   transport · Ready on one row, with phone-width button trims; checked at
   360 and 390 px (`client/src/bar-layout.ct.spec.ts`).
2. **The Pause tooltip covers the song title.** The tooltip for the
   focused or hovered bar button sits on top of the title and artist line
   above the buttons.
   **Done 2026-11-28**: Bar tooltips open above the whole Bar
   (`data-tooltip-boundary`) and are clamped to the viewport.
3. **Lyric lines overlap at the top of the tab.** Two lines of alphaTab's
   own lyrics row (under the staff, not the app's lyrics strip) draw on top
   of each other and can't be read. Check alphaTab's lyric spacing settings
   before working around it (constitution Principle V).

   **Done (2026-11-28, branch `fix/alphatab-lyric-rows-overlap`).** The
   screenshot (Creep's vocal track at bar 10) showed neighboring syllables
   in *one* row running into each other, not two stacked rows: no catalog
   song has two lyric lines on one beat. Causes, all in alphaTab 1.9.0:
   - Its lyrics effect never widens a beat for a long syllable: the
     effect's `EffectInfo` lacks `contributesToBeatSpacing: true` (fermatas
     and ornaments set it), so beat spacing follows note lengths only.
     It's internal, with no setting, and alphaTab's `develop` branch still
     lacks it. `stretchForce` and `barsPerRow` can't help: a phone row
     already holds one bar.
   - The phone zoom (1.3) enlarged the lyric font to 15.6 px.
   - Stacked lines (a later pass's words) are spaced by the ink height of
     the line above, so a line of x-height-only syllables leaves too
     little room (upstream issue #3035 is related).
   Fix: a `pnpm patch` of alphaTab sets that flag; `tab-renderer.ts` keeps
   the lyric font at alphaTab's 12 px on screen
   (`resources.elementFonts`) and sets `display.lyricLinesPaddingBetween`
   to 8. Before the fix, the lead vocal tracks of 10 catalog songs with GP
   lyrics had 0 to 114 overlapping syllable pairs each at 390 px; after
   it, none at 390 or 1280 px. Test: `alphatab-lyrics-layout.ct.spec.ts`
   with the synthetic `dense-lyrics.gp`.
   PR #58 doesn't make this worse: its Dirty Little Secret fix only edits
   the track's line 2, and alphaTab ignores track-level lines when beats
   carry their own lyrics, so alphaTab still draws one row there.
