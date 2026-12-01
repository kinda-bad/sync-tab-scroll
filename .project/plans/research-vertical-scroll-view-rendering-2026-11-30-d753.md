---
topic: vertical-scroll-view — how to draw a vertically scrolling tab for a phone held upright
date: 2026-11-30
status: complete
---

# Research: Drawing the Vertical Scroll View

## Question

The backlogged feature `vertical-scroll-view` asks for a Guitar Hero–style
view: the tab moves vertically past a fixed line, so a phone held upright
can follow along (the horizontal view needs landscape). alphaTab has no
vertical layout, so how should the tab be drawn? Constitution Principle V
says to check alphaTab first. Three candidates, compared against the
installed alphaTab (1.9.0) and the existing views in `client/src`:

- **(a) Stacked one-bar rows**: alphaTab's page layout with
  `display.barsPerRow = 1`, scrolled smoothly.
- **(b) Rotating a horizontal render**: the horizontal view's one-line
  staff turned 90° with a CSS transform.
- **(c) A custom note highway**: our own canvas, drawn from alphaTab's
  score model and timed by alphaTab's player.

For each: effort, what's lost (click-to-seek, repeats, early stop,
lyrics, themes), performance on a phone, and how it fits the View setting
in Settings › View.

## Findings

### What exists today

- **Paged view** (`createTabSettings` in `client/src/tab/tab-renderer.ts`):
  `LayoutMode.Page`, `ScrollMode.Continuous` through our own
  `customScrollHandler` (`vertical-scroll-handler.ts`). It jumps each new
  row to the top, stopping `ROW_HEADROOM_PX` (24) short so the section
  label shows. `player.scrollOffsetY` carries the top lyrics strip's
  offset. Bars per row is alphaTab's native `display.barsPerRow`.
- **Horizontal view** (`horizontal-scroll-view`):
  `LayoutMode.Horizontal` with `ScrollMode.Smooth` inside its own band.
  Its parts are a custom `forceScrollTo` (`horizontal-scroll-handler.ts`,
  working around an alphaTab 1.9.0 axis bug), a fit of staff height to the
  band plus cursor parking (`horizontal-fit.ts`), an early-stop dim placed
  in the scrolled sheet (`playback-engine.ts` `placeEarlyStopScrim`), and
  a lyrics band (`horizontal-lyrics-band.ts`) that extrapolates alphaTab's
  position reports per frame.
- **The setting**: `preferences.ts` `horizontalView` is an on/off
  persisted boolean, shown as one toggle row
  (`HorizontalViewSetting.svelte`) in Settings › View. The engine stores
  `horizontal: boolean` and rebuilds when it flips, because alphaTab
  caches the scroll element at construction.

### Key finding: alphaTab already has vertical smooth scrolling

alphaTab 1.9.0 ships `VerticalSmoothScrollHandler`, the default handler
for `LayoutMode.Page` plus `ScrollMode.Smooth`
(`dist/alphaTab.core.mjs`, the `ScrollHandlers.ts` section). When a
system (row) starts, its top sits at `scrollOffsetY`. The handler then
scrolls linearly by that row's height over the row's playback time,
computed from the tick cache including tempo changes. With
`barsPerRow = 1`, each row is one bar, so the page glides up one bar's
height per bar. This is option (a) almost as it comes, and it is the
Principle V answer to "does alphaTab already do this?".

**Spike** (a throwaway Playwright component test, not committed): a
120-bar alphaTex score mixing a bar of 16th notes, a bar of 4-note
eighth-note chords and a plain quarter-note bar. Viewport 390×844, render
scale 1.3 (the app's phone scale), a 700 px scroll box, `scrollOffsetY
= -300`, synth playback:

| Measured | Result |
|---|---|
| Rows | 120 systems, 153–195 px tall, max 320 px wide in a 390 px box: **no horizontal overflow**, even for the 16th-note bar at phone scale |
| Render, desktop CPU | ~0.38 s for 120 bars |
| Render, CPU throttled 4× (CDP `Emulation.setCPUThrottlingRate`) | ~0.9 s |
| Scroll while playing | Never moved backward, at most 2 px per frame, about 50–80 px/s at 120 bpm. The speed changes from row to row because each row scrolls its own height in one bar's time and rows differ in height. That's the same kind of varying speed the user accepted in the horizontal view |
| Frame gaps while playing, throttled 4× | p50 8.3 ms (the desktop's 120 Hz frame), p95 9.9 ms, max 17 ms (one skipped frame). No stalls beyond that |
| Start of the song | `scrollTop` sat at 0 for the first ~600 ms. A negative offset clamps at 0, so **bar 1 can't reach the line** without top padding |
| End of the song | The handler pads the canvas bottom by `scrollContainer.width + scrollOffsetX` (`padding-bottom: 390px`). That's the wrong axis, the same mix-up as the `forceScrollTo` bug we already work around. It sufficed in the spike only by coincidence. On a taller screen, or with the line lower down, **the last rows can't reach the line** |

Caveats: these numbers come from desktop Chromium, throttled to stand in
for a phone, not from a real phone. The spike's score has no lyrics,
section markers or effect bands, which add row height. Smooth scrolling
moves in steps under 1 px per frame, and integer `scrollTop` steps can
look like faint stutter on some screens. Check on a real phone.

### (a) Stacked one-bar rows

**What it is**: the paged view's engine with `barsPerRow` forced to 1,
`ScrollMode.Smooth`, and a fixed line at `scrollOffsetY`. The tab reads
top to bottom like a teleprompter. Within the current row, the on-time
position is still alphaTab's beat cursor moving left to right. The
horizontal line marks how far through the bar you are; it isn't a strike
line notes cross. Content can only move **up**, toward a line near the
top or middle. Notes can't come down toward a line near the bottom,
because that would mean reading upward.

**Effort: small, about 1–2 days with tests.**
- `createTabSettings`: a third layout branch (Page, `barsPerRow = 1`,
  `ScrollMode.Smooth`, `scrollElement` = a view band, or the page).
- A custom `customScrollHandler` for the smooth mode, needed for the same
  reason as the other two views: our own `forceScrollTo` (Start, pause,
  start marker, Spotlight and click-to-seek park the current row on the
  line). It must also combine the line's offset with the top lyrics
  strip's offset, which `scrollOffsetY` carries today.
- Top and bottom padding sized from the band's height and the line's
  position, so bar 1 and the last bar both reach the line. This is the
  horizontal view's left-pad idea turned 90°, and it replaces alphaTab's
  width-based bottom padding.
- The early-stop dim: place it from the stop beat's bounds through the end
  of the sheet, as `placeEarlyStopScrim` does horizontally. That beats
  the paged view's fixed bottom-third scrim, which means nothing when the
  sheet is always moving.
- The setting and the engine: see "Fit with Settings › View" below.

**What's lost**: almost nothing.
- Click-to-seek: native (page layout, untransformed), works as in the
  paged view.
- Repeats: like the paged and horizontal views, each written bar is laid
  out once and the sheet jumps back up at a repeat sign (alphaTab has no
  unrolled layout).
- Lyrics: alphaTab's own lyric rows under the staff, and the ticker or
  Smooth strip at the top or bottom, work unchanged.
- Themes, percussion (score staff), techniques, rhythm: everything
  alphaTab draws today, because alphaTab still draws it.
- What it doesn't give: notes falling toward a strike line, and an even
  speed down the screen (row height varies).

**Phone performance**: the same render path and cost as the paged view,
with more and shorter rows. The spike's throttled numbers above show no
stalls. alphaTab's lazy loading keeps only the visible SVG chunks in the
DOM.

### (b) Rotating a horizontal render

**What it is**: the horizontal view's band rotated −90° (its right end,
the future, at the top), so the sheet scrolls down past a horizontal
playhead line.

**Effort: the pixels are cheap (a CSS transform on the band), but making
it usable is several days, and it still reads badly.**

**What's lost**:
- **Readability**: every fret number, bar number, section label and
  alphaTab lyric is sideways. Stems and beams point sideways. Turning each
  `<text>` element back by post-processing alphaTab's SVG output would
  have to rerun on every lazily rendered chunk, and still leaves rhythm
  marks sideways. That's fragile DOM surgery on a library's output, which
  is what Principle V steers away from.
- **Click-to-seek**: alphaTab maps a click by `pageX`/`pageY` minus the
  container's `getBoundingClientRect()` left/top
  (`BrowserMouseEventArgs.getX`/`getY`). Under rotation that box is the
  rotated element's axis-aligned box, so the axes are swapped and every
  click lands on the wrong beat. The fix means turning off alphaTab's
  built-in click handling and writing our own inverse-transform hit test
  through `boundsLookup.getBeatAtPos`. `session-sync-binding.ts` relies on
  the native click-to-seek being on.
- The lyrics band would need rotating too (sideways text again) or
  rebuilding as a vertical column.
- Repeats, early stop and themes carry over from the horizontal view.

**Phone performance**: fine. A transform is cheap on the GPU, and the
horizontal view's scroll cost is unchanged.

**Verdict**: rejected without a spike. The sideways text alone rules it
out for a band reading tab in rehearsal.

### (c) A custom note highway

**What it is**: our own `<canvas>`, with one lane per string across the
phone's width (or one lane per kit piece for drums). Fret-number "gems"
are placed at `y = (noteTick − nowTick) × pxPerTick` and fall toward a
strike line near the bottom. A `requestAnimationFrame` loop draws only
what's on screen. alphaTab stays the audio engine and the clock.

**What we can reuse**:
- Timing: alphaTab's player (`api.tickPosition`, position events) and the
  per-frame extrapolation `horizontal-lyrics-band.ts` already does.
- A clock without notation: `client/src/playback/headless-player.ts`
  runs a full alphaTab instance in a hidden container for the Lyrics
  part. The highway's engine could be built the same way, so alphaTab
  renders nothing visible and the canvas is the only view.
- The model: `score.tracks[i].staves[0].bars[].voices[].beats[].notes[]`
  (`fret`, `string`, effects), with beat start ticks from
  `tickCache.getBeatStart`. `api.tickCache.masterBars` is sorted by play
  time with repeats unrolled. So unlike every alphaTab layout, the
  highway could **play repeats forward** and never jump back.
- Lyrics: the lyrics band's placed-syllable stream is already on the
  playback timeline, so a lyric column beside the highway could share the
  highway's time axis.
- Themes: `brand-colors.ts` already holds per-theme palettes.

**Effort: large, about 1–2+ weeks for guitar and bass basics, more for
drums, and open-ended for techniques.** A canvas renderer, lane and gem
layout, chord stacking, our own hit test for click-to-seek (y to tick:
simple), the early stop as a line across the highway, a drum lane map
from GP percussion articulations, high-DPI canvas sizing, and tests for
all of it.

**What's lost**: everything alphaTab's notation shows that we don't
redraw ourselves: rhythm shown only by spacing (no stems or durations),
bends, slides, hammer-ons and pull-offs, ties, let-ring, palm mute,
harmonics, vibrato, dead notes, section markers and bar numbers. Each
one is a feature we'd draw and test ourselves, and a gap from what the
other two views show. Percussion needs a separate design. This is also a
second renderer to keep in step with alphaTab's model forever. The
constitution's Principle V rationale was written after a hand-built
overlay that drifted from alphaTab's render. The risk here is smaller,
since the highway reads the model rather than reconciling against
alphaTab's drawing, but it's the same kind of parallel mechanism.

**Phone performance**: probably the cheapest per frame (tens of gems,
one canvas, no layout). It's still a main-thread rAF loop, competing
with alphaTab's main-thread work (`core.useWorkers = false`) the way the
lyrics band already does. Not spiked.

**What it uniquely gives**: true Guitar Hero motion (notes coming down
to a line at the bottom), an even speed down the screen, repeats read
forward, and a lyric column on the same time axis.

### Fit with Settings › View

Today the view is a single toggle (`horizontalView`, on/off). A third
view needs:

- **One "View" choice with three options**: Paged / Horizontal /
  Vertical, as a segmented control. The persisted preference changes from
  a boolean to an enum. The old stored values migrate as on → Horizontal
  and off → Paged, under a new key or a codec that reads both. The
  engine's `horizontal: boolean` becomes a layout value, rebuilt on change
  as today. Bars per row is disabled for anything but Paged (it's already
  ignored by Horizontal).
- **Orientation**: the horizontal view's "Turn your phone sideways"
  prompt could offer "Use the vertical view" next to "Use the paged view
  instead". Whether the vertical view should prompt the other way in
  landscape is a decision (below).
- **Alternative for (a) only**: because (a) is really "the paged view,
  scrolled smoothly", it could ship as a scroll style on the paged view
  (Scrolling: Row by row / Smooth). It would then work with any bars per
  row value, not just 1, and leave the View choice as it is. That's
  cheaper in UI terms, but it doesn't read as a "vertical view".

## Recommendation

**Build (a), stacked one-bar rows on alphaTab's own
`VerticalSmoothScrollHandler`.** It's the Principle V answer: alphaTab
already does vertical smooth scrolling, and the spike shows it fits a
portrait phone with no sideways overflow and scrolls smoothly under a 4×
CPU throttle. It keeps every notation feature, theme, lyric mode and the
native click-to-seek. The work is small and follows the horizontal
view's pattern: a custom `forceScrollTo`, top and bottom padding sized
by height (alphaTab's bottom padding uses the wrong axis), and an
early-stop dim placed in the sheet. Make it the third option in a
three-way View choice.

What (a) does not give is Guitar Hero motion. Notes don't fall toward a
line at the bottom: the tab rises like a teleprompter, and a beat cursor
still moves across each row. If the user wants real falling notes, that
is (c), a separate and much larger feature that should be its own
backlog item, built after (a) proves whether portrait playback gets used.

Next steps: `/ardd-refine ui` (the three-way View setting, the vertical
view's layout, line position and lyric placement) and `/ardd-refine
infrastructure` (the layout, scroll handler and padding), then
`/ardd-plan vertical-scroll-view`. If the user wants (c) after all,
`/ardd-backlog` a separate "note highway view".

## Rejected Alternatives

- **(b) Rotating the horizontal render**: sideways fret numbers and
  labels, and click-to-seek's axes swap under rotation. Fixing both means
  post-processing alphaTab's SVG and replacing its click handling, and
  rhythm marks would still be sideways.
- **(c) As the first version**: about 5–10 times the effort of (a), and
  drops every technique and rhythm mark alphaTab draws. Kept as a possible
  later feature, not rejected outright.
- **Reusing alphaTab's smooth handler unmodified**: the spike showed bar 1
  can't reach the line (the offset clamps at the top) and the bottom
  padding is sized from the container's width, so we need our own handler
  and padding, as the horizontal view did.

## Open Questions

For the user:

1. **Falling notes or rising rows?** Does the vertical view need notes
   coming *down* to a line near the bottom (Guitar Hero, option c, about
   1–2+ weeks and simplified notation)? Or is the tab rising past a line
   near the top, with full notation and a cursor across each row, good
   enough (option a, about 1–2 days)? Proposed default: rising rows (a).
2. **Where the line sits, and whether to draw it** (for a): a line about
   a third of the way down, with the current bar's top meeting it as the
   bar starts? Or no line, just alphaTab's bar highlight and beat cursor,
   with the current bar kept in the upper third? Proposed default: no
   drawn line, current bar at about the upper third (the line in (a)
   marks progress through the bar, not the beat, which may confuse).
3. **Lyrics**: keep the ticker or Smooth strip as the paged view has it
   (top or bottom, per the existing setting), plus alphaTab's own lyric
   rows under each bar? Or add a vertical lyric column? Proposed default:
   keep the strip as it is. A column only makes sense with (c).
4. **Where the setting lives**: a three-way View choice (Paged /
   Horizontal / Vertical)? Or a "Smooth" scroll style on the paged view
   that works with any bars per row? Proposed default: three-way View
   choice, with bars per row fixed at 1 in Vertical.
5. **Orientation prompts**: should the horizontal view's portrait prompt
   offer "Use the vertical view"? Should the vertical view do anything in
   landscape? Proposed default: add the button to the horizontal view's
   prompt; the vertical view works in any orientation and doesn't prompt.
6. **Bars per row on wide screens**: one bar per row on a tablet or desktop
   leaves very wide bars. Should Vertical always use one bar per row, or
   follow the user's bars per row above phone width? Proposed default:
   always one bar per row; revisit if a tablet user asks.

Technical follow-ups for the plan:

- Report upstream: `VerticalSmoothScrollHandler` sizes its bottom padding
  from `scrollContainer.width + scrollOffsetX`. It's a sibling of the
  `HorizontalSmoothScrollHandler.forceScrollTo` axis bug already noted in
  infrastructure.md.
- Check on a real phone: smooth-scroll stutter from integer `scrollTop`
  steps, and row heights with lyrics, markers and effect bands.
