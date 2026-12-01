---
slug: vertical-scroll-view
status: backlogged
logged: 2026-11-28
---

A vertical playback view, Guitar Hero style: the tab scrolls vertically
past a fixed line instead of horizontally (the horizontal view) or in
wrapped rows (the paged view). The lyrics either stay as they are (the
ticker strip, or the Smooth band) or also scroll vertically alongside the
tab (user, 2026-11-28).

Context: the user is happy with the horizontal view for now (its band's
varying speed, the tab jumping back at repeats, and the "Turn your phone
sideways" prompt are all fine as they are). A vertical view would suit a
phone held upright, which the horizontal view can't use.

To decide:
- How the tab is drawn: alphaTab has no vertical layout, so this means
  rotating a horizontal render, drawing notes ourselves (a highway of
  strings with fret numbers coming down), or stacking one-bar rows. Check
  alphaTab first (constitution Principle V). Researched 2026-11-30
  (`research-vertical-scroll-view-rendering-2026-11-30-d753.md`): it
  recommends stacking one-bar rows.
- Which way it moves (notes coming down toward a line near the bottom, as
  in Guitar Hero, or scrolling up) and where the playhead sits.
- Lyrics: keep the Smooth strip at the top or bottom, or a vertical lyric
  column beside the tab moving in step.
- Whether it's a third option next to the paged and horizontal views in
  Settings › View, and how it handles repeats, the early-stop point and
  click-to-seek.
