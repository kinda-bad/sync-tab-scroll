---
status: planned      # done directly 2026-11-28 (feat/settings-tidy-up), no plan file
created: 2026-11-28
plan: null
---

# Feedback

On the reorganized Settings menu (`settings-menu-reorganization`): "settings
menu is much better" (user, 2026-11-28), with these notes on the Playback,
View, Lyrics and Audio tabs. Code:
`client/src/components/SettingsModal.svelte`; spec: ui.md Settings.

## UX
- [x] F001 **Playback: the number inputs don't say what they are.** The Early
  stop point and Lobby cursor inputs take a bar number (ui.md "Bars, not
  ticks"), but nothing next to the box says so. Each needs a visible label
  saying it's a measure (e.g. "Measure" before or in the box), not just a
  section heading or hint. [artifacts: ui]
- [x] F002 **Playback: the tab's layout and flow need work** (user: "overall the
  layout/flow on this tab needs work"). No specifics yet; to settle at plan
  time with the user, likely together with F001 and the pick-a-measure
  feature (`pick-measure-from-tab`). [artifacts: ui]
- [x] F003 **View: the theme control should be a dropdown.** With three themes
  (Riot, Cyberpunk, Mono), the "Theme: Riot" button that cycles on click is a
  poor fit: you can't see the choices or go straight to one. Make it a select
  (a native `<select>` or a styled listbox) listing every theme. Light/dark
  stays its own control. [artifacts: ui, brand]
- [x] F004 **View: one set of Bars per row inputs, plus a host "everyone follows
  me" toggle.** Today Bars per row is one group with two rows, "Just you" and
  the host's "For everyone" (ui.md, G31 in the away-mode guesses). Instead:
  - a single Bars per row control, which sets your own layout;
  - for the host only, a toggle that makes everyone else's view follow the
    host's own Bars per row value (live, while it's on).
  To settle at plan time: what a non-host sees while the toggle is on (their
  control disabled, showing the host's value?), whether their own choice
  comes back when it's turned off, and how this maps onto the existing
  `hostBarsPerRow` session field. [artifacts: ui, datamodel, infrastructure]
- [x] F005 **Lyrics: split Measure markers into two settings**: show or hide the
  bar line (the "|"), and show or hide the bar number. Today one toggle
  shows both (ui.md "Measure markers", `lyrics-measure-markers-preference.ts`).
  They apply to every lyrics view that draws markers: the ticker (both its
  step-by-step and Smooth styles) and the horizontal view's band. To settle
  at plan time: the defaults, and how an existing "on" maps (likely both
  on). [artifacts: ui]
- [x] F006 **Audio: in recording mode, replace the parts list with the
  message.** When the audio source is the recording, the per-part mute list
  and the mute-all button should be hidden and replaced by the "unavailable
  while playing the recording" text. Today the text shows under the list
  instead. [artifacts: ui]
- [x] F007 **Audio: separate controls for the visual and the audible
  metronome.** Today one Metronome toggle covers both. Split it into two
  settings. In recording mode, hide the audible metronome's control and show
  a short explanation that it isn't available with the recording (no need to
  say it's an alphaTab limitation). The visual metronome stays available.
  To settle at plan time: the defaults, and how today's single stored value
  maps onto the two. [artifacts: ui]
- [x] F008 **Move Count-in from Audio to Playback.** The tabs themselves are
  fine, but Count-in belongs with the other playback settings (user,
  2026-11-28: "i think count-in belongs under playback"). Fold it into the
  Playback layout rework in F002. [artifacts: ui]
