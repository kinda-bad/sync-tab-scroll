---
slug: progress-strip-times-and-seek
status: tasked
logged: 2026-11-30
plan: plan-progress-strip-times-and-seek-2026-11-30-d7c4.md
tasks: tasks-progress-strip-times-and-seek-4e4f.md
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
- **Only the host can seek** from the strip, and only while paused or
  stopped, as with seeking today (ui.md, Host controls), for now. For
  everyone else the strip is read-only.
- **Every time label is the time since the start of the song**, the current
  time and each marker's time alike. Nothing is relative to the start
  marker or to another marker ("nothing relative").
- **Hovering shows a preview** of where a click would land: both the time
  and the bar and beat.
- **The Left and Right arrow keys seek by bar** ("by bar i guess"), so a
  click snaps to a beat but an arrow press moves to a bar start:
  - **Left**, mid-bar: to the start of the current bar. Already at a bar's
    start: to the start of the previous bar. Already at the start: wraps
    around to the start of the last bar.
  - **Right**: to the start of the next bar. At the last bar: wraps back
    to the start.
  - **The markers are the ends.** "The start" is the custom start marker
    when one is set, otherwise bar 1; "the last bar" is the early-stop
    point's bar when one is set, otherwise the song's last bar. The arrows
    never leave the marked region.
  - **Shift+Left and Shift+Right** do the same but ignore the markers,
    stepping and wrapping across the whole song. Clicking the strip, or
    clearing the markers, also gets outside the marked region.
  - Checked 2026-11-30: no app code handles Shift+Left or Shift+Right (the
    only keyboard handlers are Tab, Shift+Tab and Esc in the Menu and
    modals). In text fields the browser uses them to extend the selection,
    and those fields keep their own behavior, as above.
- **No seeking from the arrows while a modal or the phone Menu page is
  open.**
- **The arrows work anywhere on the page**, not only when the strip has
  focus, except where those keys already do something else. No app code
  handles the arrows today; the browser does, in text and number fields
  (the Settings measure inputs), sliders, selects, the Menu's lists, and
  wherever they scroll the page or the horizontal view, so those keep their
  own behavior.
- **The right edge shows the whole song's length.**

To decide:
- How thick, and how the labels stay readable on each theme's fill (riot
  stripes, cyberpunk marquee, mono) and at phone width: the current-time
  label must not collide with the duration or marker labels near the ends.
- Whether times follow the recording or the synth when the audio source is
  a recording (`sync-tabs-to-real-audio`).
- How the markers look (ticks, flags) and whether they appear in the Lobby
  as well as during playback.
- Accessibility: the strip is a `progressbar` today. For the host, a
  seekable one is a `slider` with arrow-key support; for others it stays a
  `progressbar`.

Related: `pick-measure-from-tab` (clicking the tab to pick a bar),
`phone-playback-layout-fixes`.
