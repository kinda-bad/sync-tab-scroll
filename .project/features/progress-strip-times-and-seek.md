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
   of the nearest bar? or even the nearest beat?"

Context: the strip's fill is `currentTime / endTime` from alphaTab's
`playerPositionChanged` (`playback-engine.ts`), a per-participant readout.
The same `HazardBar` component also draws per-participant readiness and,
through a CSS class, the lyric-timing highlight, so the changes may belong
in a playback-only variant rather than in `HazardBar` itself.

To decide:
- Snap target for click-to-seek: the nearest bar start or the nearest beat.
  The user leans toward bars. The bar map (`bar-tick.ts`) already turns
  bars into ticks.
- Who can seek from the strip. Today only the host can seek, and only while
  paused or stopped (ui.md, Host controls). Whether the strip follows that
  rule or also allows seeking during playback; for non-hosts, whether it's
  read-only.
- How thick, and how the labels stay readable on each theme's fill (riot
  stripes, cyberpunk marquee, mono) and at phone width: the current-time
  label must not collide with the duration or marker labels near the ends.
- Which length to show: the whole song or the stretch between the start and
  early-stop markers. Also whether times follow the recording or the synth
  when the audio source is a recording (`sync-tabs-to-real-audio`).
- How the markers look (ticks, flags) and whether they appear in the Lobby
  as well as during playback.
- Hover or drag feedback before the click (a preview time or bar number),
  and a keyboard path for seeking (the strip is a `progressbar` today; a
  seekable one is a `slider`).

Related: `pick-measure-from-tab` (clicking the tab to pick a bar),
`phone-playback-layout-fixes`.
