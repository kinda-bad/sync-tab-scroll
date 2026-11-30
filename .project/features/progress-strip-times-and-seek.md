---
slug: progress-strip-times-and-seek
status: backlogged
logged: 2026-11-30
---

Improve the playback progress strip at the top of the tab (the hazard strip,
`HazardBar` in `Bar.svelte`) (user, 2026-11-30: "the overall progress bar at
the top of tab displays should be improve").

What the user asked for:

1. **Thicker.** Today it's `0.5rem` tall.
2. **Current play time** in `mm:ss`, shown at the progress indicator (the
   fill's leading edge), moving with it.
3. **Song length** in `mm:ss` at the right edge of the strip.
4. **Custom start and early-stop markers**, when set, shown on the strip
   with their times (`per-song-default-start-point`,
   `host-set-early-stop-point-for`).
5. **Click to seek** to roughly that position, snapped to "maybe the start
   of the nearest bar? or even the nearest beat?" (settled: the beat, below).

Context: the strip's fill is `currentTime / endTime` from alphaTab's
`playerPositionChanged` (`playback-engine.ts`), a per-participant readout.
The same `HazardBar` component also draws per-participant readiness and,
through a CSS class, the lyric-timing highlight, so the changes may belong
in a playback-only variant rather than in `HazardBar` itself.

**Decisions (user, 2026-11-30):**
- **Snap to the nearest beat**, if possible ("i actually prefer beat, if
  possible"). Fall back to the nearest bar start only if beats turn out to
  be impractical. The bar map (`bar-tick.ts`) turns bars into ticks; beats
  need a finer map.
- **Only the host can seek** from the strip, for now. For everyone else the
  strip is read-only.
- **Every time label is the time since the start of the song**, the current
  time and each marker's time alike. Nothing is relative to the start
  marker or to another marker ("nothing relative").
- **Hovering shows a preview** of where a click would land.
- **The Left and Right arrow keys seek.**

To decide:
- Whether host seeking from the strip is allowed during playback or, like
  seeking today, only while paused or stopped (ui.md, Host controls).
- How far one arrow-key press moves (a beat, to match the snap, or a bar),
  and whether the strip must have focus or the arrows work anywhere on the
  page.
- What the hover preview shows: the time, the bar and beat, or both.
- How thick, and how the labels stay readable on each theme's fill (riot
  stripes, cyberpunk marquee, mono) and at phone width: the current-time
  label must not collide with the duration or marker labels near the ends.
- Which length to show at the right edge. The whole song fits the "nothing
  relative" decision, but this wasn't asked directly. Also whether times follow the recording or the synth
  when the audio source is a recording (`sync-tabs-to-real-audio`).
- How the markers look (ticks, flags) and whether they appear in the Lobby
  as well as during playback.
- Accessibility: the strip is a `progressbar` today. For the host, a
  seekable one is a `slider` with arrow-key support; for others it stays a
  `progressbar`.

Related: `pick-measure-from-tab` (clicking the tab to pick a bar),
`phone-playback-layout-fixes`.
