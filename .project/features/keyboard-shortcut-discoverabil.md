---
slug: keyboard-shortcut-discoverabil
status: backlogged
logged: 2026-11-30
---

Make the app's keyboard shortcuts discoverable in the UI, so people can find out which keys do what without reading the docs (user, 2026-11-30).

Why: keyboard control is growing. The planned progress-strip seeking adds Left/Right and Shift+Left/Right anywhere on the page (`progress-strip-times-and-seek`), and `pick-measure-from-tab` adds Escape to cancel pick mode, on top of Space for the host's start, pause and resume (#99) and the existing Tab, Shift+Tab and Esc in the Menu and modals. None of these are shown anywhere in the app today.

Likely shape (to decide when planned):
- A shortcuts list (in the Help/Info/About panel, or opened with a "?" key), generated from one registry of shortcuts so the list can't drift from the handlers.
- Hints where the keys act: key names in the tooltips of the controls they drive (Start/Pause/Resume for Space, the strip for the arrows, the pick-measure target button for Escape). The Bar's icon-only buttons already have the hover/long-press tooltip; the strip and the target button would need one.
- Touch devices have no keyboard: hide or play down the list there.

Related: `progress-strip-times-and-seek`, `pick-measure-from-tab`, `help-info-about-panel-in-nav-b`, `hover-long-press-tooltip-for-i`.
