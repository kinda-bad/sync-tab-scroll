---
status: approved
branch: feat/progress-strip-times-and-seek
created: 2026-11-30
features: [progress-strip-times-and-seek]
surfaced-defects: []
---

# Plan: progress strip times and seek

## Goal

Turn the hazard strip at the top of the screen into a song-position strip,
thicker and labeled with the current time, the song's length and the start
and early-stop markers. The host can seek from it while paused or stopped:
a click snaps to the nearest beat, and the arrow keys step by bar.

## Scope

**In** (feature `progress-strip-times-and-seek`, including all the decisions
recorded in its entry on 2026-11-30):

- A thicker strip, with labels that stay readable on riot, cyberpunk and
  mono, and at 360px.
- The current time (`m:ss`) at the fill's leading edge, moving with it, and
  the whole song's length (`m:ss`) at the right edge.
- The start marker (`Session.startMarkerBar`) and early-stop point
  (`Session.earlyStopTick`), when set, drawn on the strip with their times.
  Every time counts from the start of the song.
- Host-only click-to-seek, snapped to the nearest beat, only while paused or
  stopped, with a hover preview of the time, bar and beat.
- Left/Right step by bar inside the marked region and Shift+Left/Right
  across the whole song, with the wrap rules from the feature entry. The
  arrows work anywhere on the page except text and number fields, sliders,
  selects, lists, the horizontal view's scroll band, an open modal and the
  phone Menu page.
- Accessibility: a `slider` for the host and a `progressbar` for everyone
  else, both with a spoken value.
- Times follow the recording when the session's audio source is the
  recording (proposed default, Open Question 2).
- `ui.md` and `brand.md` updated to match.

**Out:**

- Seeking while running, and seeking by non-hosts (the feature entry: "for
  now").
- Picking a bar by clicking the tab (`pick-measure-from-tab`), and the phone
  layout work in `phone-playback-layout-fixes`.
- Setting or moving markers from the strip. Markers are display only here;
  they are still set in Settings › Playback.
- Home/End and Page Up/Down keys (Open Question 9).
- Fixing `beat-clock.ts` and `tempo-lookup.ts`, which walk the written bars
  and ignore repeats (see Technical Approach, "Beats"). This plan doesn't
  depend on them. Worth an `/ardd-feedback` entry of its own.
- Server changes. Seeks use the existing `playback-control seek`, and the
  markers already reach every client.

## Technical Approach

### What the code does today

- `HazardBar.svelte` is a 0.5rem `role="progressbar"` div filled through
  `--hazard-fill`. It is legacy-mode Svelte (`export let`). `Bar.svelte`
  mounts it in a fixed `.hazard-wrap` at `top: 0`.
- `App.svelte` sets its fill (`barProgress`) to `$playbackProgress` in the
  Playback view and to the readiness ratio in the Lobby.
- `playback-engine.ts` writes `playbackProgress` (a narrow store, ratio
  0–1) from `playerPositionChanged` as `currentTime / endTime`.
- `ws-client.ts` switches the view to `playback` on `running`, keeps it
  there on `paused`, and returns to `lobby` on `stopped`. So "stopped" is the
  Lobby, where the strip shows readiness today, not position.
- Host seeking today is alphaTab's own click-to-seek on the tab, which
  `session-sync-binding.ts` enables for the host while not running. It
  broadcasts the seek only after a `beatMouseDown`
  (`clickSeekArmed`), and while stopped it holds the clicked tick locally
  (`heldClickTick`) until the server echoes it. Otherwise `correctDrift`'s
  stopped park snaps the cursor back.
- The strip's height is assumed in three places: `App.svelte`'s
  `.app-content.with-bar` padding (`--space-6`), `lyrics.css`'s top-ticker
  offset (`--space-6`), and the Menu side panel ("just under the hazard
  strip", ui.md).
- Space already has a host transport rule in `ui/space-toggle.ts`
  (`spaceAction`), dispatched from `App.svelte`'s window `keydown`. This is
  the pattern the arrows follow. No code handles the arrow keys yet.

### What alphaTab already offers (Principle V)

- **Bars and beats in playback order: `api.tickCache.masterBars`.** Each
  `MasterBarTickLookup` gives `start`/`end` ticks with repeats already
  expanded, plus its `masterBar` (time signature, `isAnacrusis`).
  `barTickMapFromLookup` already reads this. alphaTab has no list of
  metric beats. Its `BeatTickLookup` chain (`firstBeat`/`nextBeat`) is a
  slice at every note or rest onset across all tracks, which is too dense
  and isn't what "bar 12, beat 3" means. Metric beats are simple
  arithmetic on each bar's span, so a beat map is practical and cheap.
- **`api.boundsLookup` is not the tool here.** It is render geometry
  (where a beat is drawn on the staff). The strip is proportional to time,
  not to the staff, and the Lyrics part's headless engine has no render and
  no `boundsLookup`. The tick cache exists for both engines once the MIDI
  loads.
- **Tempo: `MasterBarTickLookup.tempoChanges`** (`{tick, tempo}`, public,
  playback order) gives an exact tick↔ms map for the synth. The repo's
  `tempo-lookup.ts` instead walks `score.masterBars[].tempoAutomations[0]`
  in written order, which is wrong after a repeat and ignores mid-bar
  changes. The new map doesn't build on it.
- **Recording time: `alphaTab.midi.MidiFileGenerator.generateSyncPoints(score)`**
  (public, static) returns the `BackingTrackSyncPoint[]` alphaTab itself
  feeds the backing-track player, each with `synthTick`, `synthTime` and
  `syncTime` (recording ms), repeats handled. Interpolating between them,
  and past the last one up to the recording's length, is the same mapping
  alphaTab applies internally (`mainTimePositionToBackingTrack`). The
  recording's length is `IBackingTrackSynthOutput.backingTrackDuration`
  (public interface, read off `api.player.output` the way `sound-mute.ts`
  already reaches the audio element). It is known only once the audio's
  metadata loads.
- **Finding: in recording mode `playerPositionChanged` reports synth
  time.** `BackingTrackPlayer` converts the audio element's time to synth
  time (`mainTimePositionFromBackingTrack`) before raising the event, and
  `endTime` is the synth's length. So today's ratio, and any label read from
  `e.currentTime`, follows the notated tempo, not the recording. Where the
  recording drifts from the score, the strip would show a different time
  than the audio. That is why times are derived from the tick (below).

### Song clock: one time axis

A new pure module, `client/src/playback/song-clock.ts`, gives one shape
for both sources:

```ts
interface SongClock {
  lengthMs: number;
  tickToMs(tick: number): number;
  msToTick(ms: number): number;
}
```

- `synthClock(lookup)` builds breakpoints from the tick cache's
  `tempoChanges`.
- `recordingClock(syncPoints, recordingLengthMs)` interpolates
  `synthTick → syncTime`. **0:00 is the score's tick 0**: the clock reads
  `syncTime − syncTime(tick 0)`, and the length is the recording's length
  minus that offset. A lead-in before the first sync point is never played,
  so it isn't counted (Open Question 3).
- The engine publishes the clock for the loaded song beside the bar map
  (below), the recording clock only when `api.score.backingTrack` is set
  (engine truth, the same test `session-sync-binding.ts` uses). Until the
  recording's length is known it publishes the synth clock, then swaps.

Everything on the strip goes through this clock: the fill, the current
time, the length, the marker times, the hover preview and the click
position. The fill and the current-time label are always
`tickToMs(tick) / lengthMs`, so the label sits on the fill's edge in both
modes. Bars, beats and markers stay in ticks, as on the wire.

### Stores (Principle I)

- `playbackProgress` (ratio) becomes `playbackPosition`, holding the
  current tick. It keeps one writer (the engine's `playerPositionChanged`
  listener) and one reset. The ratio and times are derived, never stored
  twice. `App.svelte` is its only reader today.
- `barTickMap` gains the beat starts and the clock: `BarPlay` gains
  `beats: number[]` (start tick of each metric beat in that pass), and
  `BarTickMap` gains `clock: SongClock | null`. Bars, beats and time change
  together, at `midiLoad` (and at the recording's metadata). One store with
  one writer avoids a second store that has to be kept in step with the
  first. `destroyEngine` already clears it, so teardown is covered
  (Principle X).

### Beats

Beat *k* of a pass starts at `start + k × (end − start) / numerator`, with
the numerator from that pass's `masterBar.timeSignatureNumerator`. This is
the same definition the beat widget uses (`beat-clock.ts`: bar duration
split by the numerator), so 6/8 counts six beats, as the widget does (Open
Question 4). An anacrusis bar's span is already short in the tick cache. Its
beats are counted from the bar's notated length, aligned to the bar's
*end*, so a one-beat pickup in 4/4 is beat 4. Before the MIDI loads,
`barTickMapFromScore` computes the same beats from written bars.

`beat-clock.ts` and `tempo-lookup.ts` remain repeat-blind (out of scope).
Moving the beat widget onto the playback-order map is the natural
follow-up, and Principle VI points that way. This plan only makes sure the
two use the same beat definition.

### Pure helpers (all in `client/src/playback/`, unit-tested first)

- `nearestBeatTick(map, ms)`: the beat start closest in *time* to `ms`
  (so a slow bar's beats are as easy to hit as a fast bar's), returning
  `{tick, bar, beat, pass}`.
- `positionLabel(map, tick)`: `{bar, beat, pass, passes}` for the hover
  preview and the slider's spoken value.
- `arrowSeekTarget(map, tick, {direction, wholeSong, startMarkerBar, earlyStopTick})`,
  implementing the feature entry's rules over `plays` in playback order:
  - **Region.** The start is the first pass of the start-marker bar, or the
    first pass. The last bar is the pass that sounds last before the
    early-stop tick (the pass *containing* `earlyStopTick − 1`, so a stop
    exactly on a bar line ends on the bar before it), or the final pass.
    With `wholeSong` (Shift) both markers are ignored.
  - **Left:** mid-bar goes to the current pass's start. At a pass start,
    within the existing 10-tick tolerance
    (`PROGRAMMATIC_SEEK_TOLERANCE_TICKS`, since alphaTab settles an
    assigned tick a tick or two off), it goes to the previous pass's start.
    At the region's start it wraps to the last bar's start.
  - **Right:** goes to the next pass's start. From the last bar it wraps
    to the region's start.
  - **Outside the region** (after a click or a cleared marker put the
    cursor there): Right goes to the region's start, and Left goes to the
    last bar's start. Pressing an arrow comes back in.
- `stripLabelLayout(...)`: the x position of each label, and which ones
  hide when the current-time label overlaps them (below), for unit tests
  without a browser.

### Host seek entry point

A strip or arrow seek has no `beatMouseDown`, so the binding wouldn't
broadcast it, and while stopped `correctDrift` would snap it back. So
`bindSessionSync` gains one host-seek function that runs what a real click
does:

1. Do nothing unless this client is host, the session isn't `running`, and
   the engine is ready.
2. While stopped, set `heldClickTick`.
3. Record `lastProgrammaticTick` and assign `api.tickPosition` (the
   cursor moves now).
4. `debouncedSendSeek(tick)`, the same 150ms debounce as clicks, so holding
   an arrow sends one seek when the host lets go.

`playback-engine.ts` exposes it as `seekAsHost(tick)` (a no-op without an
engine), the same module-function shape as `setEngineEarlyStop`. The
click-seek path stays as it is. Both now share the hold/send code instead
of duplicating it (Principle VI).

### The strip component

A new runes component, `PlaybackStrip.svelte` (Svelte 5 runes: `$props`,
`$derived`, no legacy syntax). It draws the fill with the existing
`.hazard-stripes led-marquee plain-fill` classes, so each theme's fill
carries over. `HazardBar.svelte` stays as it is for readiness. Splitting
them keeps readiness's `progressbar` and the strip's `slider` separate, and
doesn't migrate a component this plan doesn't otherwise need to change.
`Bar.svelte` mounts one or the other in `.hazard-wrap`.

- **When it shows (Open Question 1).** Proposed: the playback strip
  whenever this device has a loaded song (`barTickMap` with a clock), in
  the Lobby and in Playback alike. Stopped is then a parked position on the
  strip that the host can seek from, as the feature's "paused or stopped"
  decision expects, and the markers show in the Lobby, where they matter
  most. The readiness fill shows only before that, with no song or part
  yet. The Lobby's status line already says "3/4 ready", so the count
  isn't lost. Without a loaded song (no part picked) there is no map, so
  the strip shows no times and can't seek.
- **Thickness (Open Question 5).** Proposed: `1.25rem`, defined once as a
  new `--strip-height` token. App padding, the top lyrics ticker and the
  Menu side panel read the token instead of `--space-6`.
- **Labels.** Monospace `--text-2xs`, on a small solid chip (`--surface`
  background, `--ink` text, `--border` edge) rather than today's
  `mix-blend-mode: difference` over the stripes. The chip reads the same on
  riot stripes, the cyberpunk marquee and mono's flat fill, and the chip
  colors already pass contrast in brand.md's table.
  - Current time: centered on the fill's edge, clamped inside the strip.
  - Length: right edge.
  - Markers: a thin vertical tick on the strip (start marker in
    `--live`, early stop in `--riot`), with its time in a chip beside the
    tick (Open Question 6).
  - **Collisions:** the current time always wins. Any length or marker chip
    it overlaps is hidden while they overlap, and two marker chips that
    overlap each other show only the early stop's. At 360px wide, 1:00 of a
    4:00 song is 90px, which is room for two chips.
- **Hover preview (host, seekable only).** A ghost line at the snapped
  beat, with a chip reading "1:23 · bar 12 beat 3". It adds "(pass 2)"
  only when that bar plays more than once (Open Question 7). It hides other
  chips it overlaps, like the current time does.
- **Click and touch.** A click (pointerup on the strip) seeks to the
  snapped beat. Proposed for touch: a tap seeks directly, and dragging
  shows the preview and seeks on release (Open Question 8).
- **Accessibility (Open Question 10).** For the host, `role="slider"`,
  focusable, with `aria-valuemin` 0, `aria-valuemax` the length in seconds,
  `aria-valuenow` the current second, and `aria-valuetext` "1:23 of 4:05,
  bar 12 beat 1". It has `aria-disabled="true"` while running, so the role
  doesn't change mid-song. For everyone else, `role="progressbar"` with the
  same `aria-valuetext`. Label: "Song position".

### Arrow keys

`client/src/ui/arrow-seek.ts` holds `arrowSeekAction(event, context)`,
which returns `{direction, wholeSong}` or null and is a sibling of
`spaceAction`:

- It handles Left/Right only. Shift selects the whole song. Alt, Ctrl and
  Meta are left alone (Alt+Left is browser Back on some platforms, and
  Cmd+Left is line start).
- It acts only for the host, while not running, with a loaded map.
- It ignores a target that uses the arrows itself: text and number inputs,
  range inputs, selects, contenteditable, `role` slider, listbox, menu,
  radiogroup, tablist, and anything inside the horizontal view's scroll
  band. The strip's own slider is the exception: it uses these same rules.
  This widens `space-toggle.ts`'s `isTextEntry` into one shared
  `ownsKey(target, key)` helper that both files use (Principle VI).
- It ignores the keys while a **modal** or the **phone Menu page** is
  open, but **not** while the desktop Menu side panel is open. That panel
  is a non-modal `dialog`, so `spaceAction`'s blanket `dialog[open]` test
  would wrongly block the arrows there. Every one of these is a native
  `<dialog>` opened with `show()`, never `showModal()`, so `:modal` can't
  tell them apart. The context therefore gets `modalOpen` (an open
  `dialog.modal-backdrop`, Modal.svelte's class) and `phoneMenuOpen` (the
  open Menu `dialog` with `aria-modal="true"`, which Menu.svelte sets only
  in its phone layout), not a single `dialogOpen`. (Whether Space should also keep working with
  the desktop Menu open isn't in scope here.)
- Key repeats are allowed: holding Right walks bar by bar, the cursor moves
  each step, and the debounce sends one seek at the end (Open Question
  11). Each step starts from the target the previous step set, not from a
  stale `api.tickPosition`.
- It calls `preventDefault` only when it acts, so the page and the
  horizontal view keep scrolling otherwise.

`App.svelte`'s existing window `keydown` handler dispatches to it next to
Space. No new listener is added, so there's nothing new to dispose.

## Proposed artifact changes

Under ardd-plan step 3c these would be confirmed with the user before
editing artifacts. That couldn't happen in this run, so nothing has been
edited yet. They are Phase 1 tasks, applied once the plan is approved
(Open Question 12).

### ui.md

- Host controls: seeking works from the tab *or* the position strip,
  paused or stopped. Add the arrow keys and their rules (copy the feature
  entry's rules), and the places the arrows are ignored.
- New "Position strip" subsection: what it shows (current time, length,
  markers), when it shows (Lobby and Playback once a song is loaded,
  readiness fill before that), the hover preview, the snap to the nearest
  beat, the label collision rule, and the slider/progressbar roles.
- "Times follow the recording in recording mode; 0:00 is the score's
  first beat."
- The Menu side panel reads "just under the position strip".

### brand.md

- The signature fill's "one device, two jobs" now names `PlaybackStrip`
  for position and `HazardBar` for readiness. Both share the fill classes.
- Add `--strip-height` and the label chip (surface/ink/border) and marker
  colors to the Signature element section. Add a row to the contrast table
  if a chip pairing isn't already covered.

No `datamodel.md` or `infrastructure.md` change: no wire or state change.

## Phase Breakdown

Phase lists are plan work-items, not live checklists. Progress is tracked
in the linked tasks file. Every code item is test-first (constitution
Principle VII): write the test, see it fail, then implement.

### Phase 1: Contract [artifacts: ui, brand]

- `ui.md`: Host controls, the Position strip subsection, recording-mode
  times, and the Menu wording, as proposed above.
- `brand.md`: the strip/HazardBar split, `--strip-height`, label chips,
  marker colors, and contrast.
- Depends on: approval and the answers to the open questions that change
  behavior (1, 2, 3, 4, 8, 10, 11).

### Phase 2: Time and beat maps (pure, vitest) [artifacts: ui]

- `song-clock.ts`: `synthClock` from `tempoChanges` (tests: constant
  tempo, a mid-bar tempo change, a repeat). `recordingClock` from sync
  points (tests: interpolation, the tail past the last point, 0:00 at tick
  0 with a lead-in offset, `msToTick` inverting `tickToMs`).
- `bar-tick.ts`: `BarPlay.beats` from the lookup and from the score
  (tests: 4/4, 3/4, 6/8 gives six beats, a pickup bar aligned to its end, a
  repeated bar gets one beat list per pass). `BarTickMap.clock`.
- `nearestBeatTick` and `positionLabel` (tests: snapping by time across a
  tempo change, a pass number only when the bar repeats).
- `arrowSeekTarget`, covering every rule above (tests: mid-bar Left,
  Left at a bar start within the tolerance, Left wrap, Right, Right wrap,
  start marker set, early stop set (including a stop exactly on a bar
  line), both set, Shift ignoring both, outside the region in each
  direction, a repeat section).
- Depends on: none (can start alongside Phase 1).

### Phase 3: Engine wiring [artifacts: ui]

- `playbackProgress` → `playbackPosition` (tick), one writer. Update
  `App.svelte` and the reset callers. Test: the store follows position
  events and resets.
- Publish `clock` (synth at `midiLoad`, recording once
  `backingTrackDuration` is known and `api.score.backingTrack` is set) with
  the bar map. Test: rebuilding the engine clears the map and clock, and
  the old engine's listeners stop writing (Principle X rebuild test).
- Host-seek entry point in `session-sync-binding.ts`, and
  `seekAsHost` in `playback-engine.ts`. Tests (CT, using
  `default-start-point.ct.spec.ts`'s harness approach, since
  `isReadyForPlayback` doesn't turn true under automation unaided): a
  host seek while stopped sends one `seek` and the cursor isn't snapped
  back before the echo; a seek while paused sends one `seek`; a non-host
  or running session sends nothing; a burst sends one debounced `seek`.
- Depends on: Phase 2.

### Phase 4: The strip [artifacts: ui, brand]

- `stripLabelLayout` (vitest): clamping at both ends, the current time
  hiding the length and marker chips it overlaps, the marker-on-marker rule,
  at 360px and at desktop width.
- `PlaybackStrip.svelte` (CT): renders the current time and length for a
  known map; shows the markers with their times only when set; host hover
  previews the time, bar and beat; a host click while paused seeks to the
  snapped beat (the `seek` sent); a non-host click and a host click while
  running do nothing; `slider` vs `progressbar` roles and `aria-valuetext`.
- `Bar.svelte`/`App.svelte`: show the strip when a song is loaded,
  `HazardBar` readiness before that (CT for both states in the Lobby).
- `--strip-height` token, consumed by App padding, the top lyrics ticker
  and the Menu panel (CT: nothing at the top of the content, the top
  ticker or the Menu panel sits under the strip).
- Theme check (CT, extending `motifs.ct.spec.ts`): the fill classes apply
  on the new strip in riot, cyberpunk and mono, and chips use the chip
  colors.
- Depends on: Phase 3.

### Phase 5: Arrow keys [artifacts: ui]

- Shared `ownsKey` helper, with `spaceAction` moved onto it (vitest:
  existing Space tests still pass; the new targets are recognized).
- `arrowSeekAction` (vitest): Left/Right/Shift, modifiers ignored, host
  only, not while running, the ignored targets, modal open, phone Menu page
  open, desktop Menu open still seeks, the strip's own slider handled.
- `App.svelte` dispatch (CT): a host's Right while paused seeks to the next
  bar; Right in a Settings measure input moves the caret and doesn't
  seek; held Right steps several bars and sends one `seek`.
- Depends on: Phases 2 and 3 (the strip isn't needed).

### Phase 6: Recording-mode check [artifacts: ui]

- CT in recording mode (with the existing recording fixtures, as
  `recording-uniform-sync.ct.spec.ts` does): the length shown is the
  recording's, the current time tracks the audio element's
  `currentTime` within a frame, and a marker's time matches the recording
  time of its tick.
- Depends on: Phases 3 and 4.

## Open Questions

Each one has a proposed default, which the plan already assumes, and an
alternative. The user approved the plan on 2026-11-30 with every default,
so each question is answered in place below.

1. **What the strip shows in the Lobby.** Stopped means the Lobby, and
   the Lobby strip shows readiness today. *Default:* once this device has
   a loaded song, the strip shows song position, markers and times in the
   Lobby too, so the host can seek from it while stopped. The readiness
   fill shows only before that; the status line keeps "3/4 ready".
   *Alternative:* the Lobby strip stays readiness, so strip seeking only
   works while paused, and Lobby seeking stays click-the-tab.
   **Answer** (user, 2026-11-30: default).
2. **Times in recording mode.** *Default:* follow the recording (its
   length, its clock), so the strip matches what you hear. *Alternative:*
   always the synth's notated time. That is simpler, but can disagree with
   the audio where the recording drifts from the score.
   **Answer** (user, 2026-11-30: default).
3. **Where 0:00 is on a recording with a lead-in.** *Default:* 0:00 is
   the score's first beat (tick 0), and the length runs from there to the
   recording's end, because the lead-in is never played. *Alternative:*
   the recording's own clock, so bar 1 might read 0:04.
   **Answer** (user, 2026-11-30: default).
4. **Beats in compound meters.** *Default:* a beat is the time signature's
   bottom note, as the beat widget counts, so 6/8 has six beats.
   *Alternative:* the felt beat (dotted quarters), so 6/8 has two and 12/8
   has four. The beat widget would change too, to stay consistent.
   **Answer** (user, 2026-11-30: default).
5. **Thickness and label style.** *Default:* `1.25rem` (20px), labels in
   small solid chips over the fill. *Alternative:* a thinner `1rem`
   strip, with labels on a row just below it (more readable, but more
   vertical space).
   **Answer** (user, 2026-11-30: default).
6. **How markers look, and where.** *Default:* a thin colored tick (start
   in the "live" color, early stop in the "riot" color) with a time chip,
   shown in the Lobby and in Playback. *Alternative:* flag-shaped markers,
   or showing them only during playback.
   **Answer** (user, 2026-11-30: default).
7. **Repeated bars in the hover preview.** *Default:* "bar 12 beat 3",
   adding "(pass 2)" only for a bar that plays more than once.
   *Alternative:* never show the pass (simpler, but two strip positions
   would read the same).
   **Answer** (user, 2026-11-30: default).
8. **Touch.** *Default:* a tap seeks at once, and a drag previews and
   seeks on release. *Alternative:* the first tap previews, and a second
   tap confirms (safer against stray taps, slower).
   **Answer** (user, 2026-11-30: default).
9. **Home/End keys.** *Default:* not in this plan; only the arrows were
   decided. *Alternative:* Home goes to the start (marker), End goes to
   the last bar, as sliders usually do.
   **Answer** (user, 2026-11-30: default).
10. **The host's strip while playing.** *Default:* the host's strip is
    always a `slider`, marked disabled while running; everyone else gets
    a `progressbar`. *Alternative:* the host's strip switches to a
    `progressbar` while running and back to a `slider` when paused.
    **Answer** (user, 2026-11-30: default).
11. **Holding an arrow key.** *Default:* the key repeats, stepping bar
    after bar, and one seek goes out when you let go. *Alternative:* one
    step per press, ignoring repeats, as Space does.
    **Answer** (user, 2026-11-30: default).
12. **Artifact edits.** *Default:* `ui.md` and `brand.md` are edited in
    Phase 1, after approval, not before (this run couldn't confirm them).
    *Alternative:* edit them now, before approval, as ardd-plan normally
    does once you confirm the proposed changes.
    **Answer** (user, 2026-11-30: default).
