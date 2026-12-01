---
slug: pick-measure-from-tab
status: implemented
logged: 2026-11-28
plan: plan-pick-measure-from-tab-2026-11-30-12fa.md
tasks: tasks-pick-measure-from-tab-1a34.md
---

Add a "target" button next to each measure-number input in Settings ›
Playback (Early stop point, Lobby cursor, and any later ones). Clicking it
hides the Settings menu until you click a measure in the tab; that measure's
number then goes into the box, and the menu comes back (user, 2026-11-28).

Likely shape: the tab already maps clicks to beats for click-to-seek
(alphaTab's `boundsLookup`), and the Settings bar inputs already convert
bar numbers to ticks through the loaded song's bar map (`bar-tick.ts`,
published by the engine). A pick mode would take the clicked beat's bar
instead of seeking.

To decide:
- How pick mode looks while the menu is hidden: a banner or toast ("Click a
  measure", with Cancel), and whether the hovered bar is highlighted.
- Whether picking also seeks, or only fills the box.
- Whether it works in the horizontal view and for non-hosts (who can't set
  these values today).
- Escape or clicking outside the tab cancels.

Related: the Playback tab's layout feedback
(`.project/feedback/feedback-settings-playback-and-view-tabs-5d21.md`).
