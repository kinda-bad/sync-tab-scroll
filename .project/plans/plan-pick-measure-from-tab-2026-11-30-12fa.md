---
status: approved
branch: feat/pick-measure-from-tab
created: 2026-11-30
features: [pick-measure-from-tab]
surfaced-defects: []
---

# Plan: Pick a measure from the tab

Drafted without the user present (2026-11-30). Every place where
`/ardd-plan` would have asked is written below as a **proposed default**
with its alternative, and listed under Open Questions. The user approved
the plan on 2026-11-30 with every proposed default; each open question is
answered in place below.

## Goal

The host can fill any Measure input in Settings › Playback by clicking a
bar in the tab instead of typing its number.

## Scope

**In:**

- A "pick from the tab" button (crosshair icon) beside each of the three
  Measure inputs in Settings › Playback: Start marker, Early stop point and
  Lobby cursor (`client/src/components/settings/PlaybackTab.svelte`,
  `MeasureField.svelte`). The feature entry names Early stop point and
  Lobby cursor "and any later ones"; Start marker is the later one that now
  exists.
- Pick mode: the Menu hides, a banner says what to do and offers Cancel, a
  click on a bar puts that bar's number in the input, and the Menu comes
  back on the same section with focus on that input.
- Cancelling: Escape, the banner's Cancel, a click outside the tab, and the
  engine going away (song, part, source or view change).
- Both the paged view and the horizontal view, during the Lobby and during
  playback.
- A hover highlight of the bar a click would pick, on mouse and pen
  (last phase, droppable; Open Question 5).
- ui.md updates for all of the above.

**Out:**

- Any server, wire or datamodel change. The pick is local to the host's
  device and only fills an input; the existing Set buttons still send the
  same `start-marker-set` / `early-stop-set` / `lobby-cursor-set`
  messages, in ticks or bars as today.
- Picking for non-hosts (they have no Measure inputs; Open Question 3).
- Picking a beat, or a position inside a bar. The inputs take bars.
- A keyboard way to pick from the tab. The number input stays the keyboard
  path.
- The progress strip's click-to-seek and arrow keys
  (`progress-strip-times-and-seek`, drafted separately); see "Shared with
  progress-strip-times-and-seek" below.
- Further layout work on the Playback tab. Its feedback file
  (`feedback-settings-playback-and-view-tabs-5d21.md`) is already
  `planned` and its items F001, F002 and F008 are done; this plan only adds
  a button to each existing control row.

## Technical Approach

### What alphaTab already gives us (Principle V)

alphaTab 1.9.0 maps every left-click on the sheet to a beat itself
(`_setupClickHandling` in `alphaTab.core.mjs`): on mouse-down it calls
`boundsLookup.getBeatAtPos(x, y)` and fires `api.beatMouseDown(beat)`, and
on mouse-up it fires `api.beatMouseUp(beat)`. Those two events fire
**whatever the player settings say**. Only the seek on release is gated,
by `settings.player.enableSeekToClick` (and range selection by
`enablePlaybackRangeSelection`; the deprecated `enableUserInteraction`
setter the app uses today sets both). So pick mode needs no hit-testing of
its own:

- turn alphaTab's seek-on-click and range selection off for the length of
  the pick, so the click doesn't move the cursor (or, for a stopped host,
  everyone's cursor);
- listen to `api.beatMouseUp` and read the bar from the beat:
  `beat.voice.bar.masterBar.index + 1`, the written 1-based bar number the
  Measure inputs already take ("Bars, not ticks", ui.md);
- the same events work in the horizontal view, which is the same
  `AlphaTabApi` with `LayoutMode.Horizontal`; the app adds no pointer
  handling of its own there (`horizontal-scroll-handler.ts` only scrolls).

A click that hits no beat (between systems, in the margin) gives
`beatMouseUp(null)`; pick mode ignores it and keeps waiting (Open
Question 6).

A repeated bar picks its bar number. The Set buttons then apply the
existing first-pass rule (`barStartTick` / `barEndTick` in `bar-tick.ts`),
exactly as if the number had been typed.

### Where the code goes

1. **`barOfBeat(beat)` in `client/src/playback/bar-tick.ts`.** One line,
   but it is the rule "a beat belongs to bar N", and it should live once
   next to the bar map that turns N into ticks (Principle VI). The
   progress strip's hover preview ("bar and beat") needs the same rule.

2. **A pick controller, `client/src/playback/measure-pick.ts`.** A narrow
   single-writer store (Principle I's permitted narrow store) holding the
   active pick or `null`: `{ target: 'start-marker' | 'early-stop' |
   'lobby-cursor' }`. API:
   - `startMeasurePick(target): Promise<number | null>` starts a pick
     (cancelling any pick already active, which resolves `null`) and
     resolves with the picked bar, or `null` when cancelled;
   - `resolveMeasurePick(bar)` and `cancelMeasurePick()` end it;
   - `measurePick` is the readable store everything else follows.
   No component reads or writes another's copy of "picking": the Menu,
   the banner, the engine binding and the Space/arrow-key guards all
   subscribe to this one store.

3. **Engine side, in `client/src/session/session-sync-binding.ts`.** The
   binding already owns alphaTab's click settings (it turns click-to-seek
   on only for a stopped or paused host) and already listens to
   `beatMouseDown`. It gains:
   - `canSeek = isHost && status !== 'running' && !picking`, so
     seek-on-click and range selection are off during a pick for
     everyone, and come back as before once it ends. Re-evaluated on each
     `measurePick` change as well as each store update.
   - a `beatMouseUp` listener that, while picking, calls
     `resolveMeasurePick(barOfBeat(beat))` for a non-null beat;
   - `clickSeekArmed` is not set (or is cleared) by a pick's
     `beatMouseDown`. Today a mouse-down arms the next `isSeek` position
     event to be broadcast as a host seek. With seek-on-click off no such
     event follows the pick, so a stale arm would let alphaTab's late seek
     after a Stop's pause go out as a stray host seek: the bug that gate
     was added to stop (per-song-default-start-point).
   - the disposer unsubscribes from `measurePick`, removes the new
     listener, and **cancels an active pick**, so a song, part, source or
     view change in the middle of a pick ends it rather than leaving the
     Menu hidden with nothing to click (Principle X; rebuild test in
     Phase 3).

   Doing this in the binding, rather than a new module beside it, keeps a
   single owner for `api.settings.player` click settings. Two writers of
   those settings would undo each other on every reconcile.

4. **UI.**
   - `MeasureField.svelte` takes an optional `onPick` prop and, when given,
     renders the crosshair `Button` (`variant="ghost"`, `iconOnly`, icon
     from `@lucide/svelte/icons/crosshair`) after the input, with an
     accessible name per field ("Pick start marker measure from the tab",
     "Pick early stop measure from the tab", "Pick lobby cursor measure from
     the tab") and a tooltip "Click a bar in the tab". It is disabled
     whenever the input is, and also when this device shows no tab (the
     Lyrics part, which runs a headless engine and has bars but no staff),
     with the hint "Pick an instrument part to pick from the tab." (Open
     Question 8).
   - `PlaybackTab.svelte` calls `startMeasurePick(target)` and, on a bar,
     assigns it to that field's input state (`startMarkerInput` etc.). It
     **does not press Set** (Open Question 1). It then focuses the input.
     The Menu stays mounted during the pick, so the other inputs keep any
     typing.
   - `Menu.svelte` stays `open` during a pick but renders hidden
     (`hidden` on the `<dialog>`, so it leaves the layout and the
     accessibility tree; on a phone this uncovers the tab and the Bar). It
     keeps its section and its history entries; nothing is pushed or
     popped. Its Escape handler ignores Escape while picking.
   - A **pick banner**, `client/src/components/MeasurePickBanner.svelte`,
     mounted in `App.svelte` beside `<Toasts />`, shown while
     `$measurePick` is set: "Click a bar in the tab for the <Start
     marker / Early stop point / Lobby cursor>." with a Cancel button.
     `role="status"`, pinned at the top of the tab area, above the
     horizontal view's portrait overlay so Cancel stays reachable there.
     It owns the window-level Escape and outside-click listeners while
     shown (disposed when hidden, Principle X): Escape cancels (with
     `preventDefault`, so nothing else acts on it); a `pointerdown` outside
     the tab container and outside the banner cancels.

5. **Hover highlight (last phase).** alphaTab fires `beatMouseMove` only
   while a button is held, so hover needs one `pointermove` listener on
   the tab container while picking (pointer type mouse or pen only):
   `boundsLookup.getBeatAtPos(x, y)` with canvas-relative coordinates,
   then `boundsLookup.findMasterBarByIndex(index).visualBounds` for a
   rectangle drawn in an absolutely positioned overlay inside the scrolled
   sheet (the same placement the horizontal view's early-stop scrim uses,
   so it scrolls with the staff). alphaTab has no built-in hover
   highlight; its selection highlight (`_cursorSelectRange`) is a
   playback-range feature and would clash with range selection, so this
   is a small custom overlay, justified here as Principle V asks.

### Keyboard and other guards

- **Space** (`client/src/ui/space-toggle.ts`) already does nothing while a
  dialog is open. The Menu is still an open `<dialog>` during a pick
  (only hidden), so Space stays inert during a pick. This is the
  proposed default: a pick is a short modal moment, and a host who
  wants to pause can cancel first.
- **Arrow keys** (planned in `progress-strip-times-and-seek`) should treat
  an active pick like an open Menu: no seeking. That plan reads
  `measurePick` once both land; this plan doesn't depend on it.
- **Escape-to-cancel** is a new keyboard shortcut. It should be listed by
  `keyboard-shortcut-discoverabil` (backlog entry being logged on another
  branch: show the app's keyboard shortcuts in the UI) alongside Space and
  the strip's arrows.

### Shared with `progress-strip-times-and-seek`

Built once, by whichever plan lands first, and reused by the other:

- **`barOfBeat(beat)` in `bar-tick.ts`.** The strip's hover preview shows
  "bar and beat" for the beat under the pointer
  (`api.tickCache.findBeat(...)` then the bar number); pick mode needs the
  bar number of a clicked beat. Same rule, one function. The strip's
  "start of current / previous / next bar" stepping belongs in
  `bar-tick.ts` too, next to `barAtTick` and `barStartTick`, but pick mode
  doesn't need it.
- **The click-settings block in `session-sync-binding.ts`** (`canSeek`,
  `clickSeekArmed`). Pick mode edits it here; the strip's seeks are sent
  directly, not through alphaTab's click, so they shouldn't need to touch
  it. If they do, the two plans' edits to that block need merging with
  care.
- **An "is something modal up" guard for global keys.** Space uses
  `dialogOpen`; the strip's arrows need it too; an active pick should
  count. If the strip plan extracts a shared `globalKeyBlocked(...)`
  helper beside `spaceAction`, pick mode should feed `measurePick` into
  it rather than add a third check.

Neither plan waits for the other: each phase below works on `main` as it
is today.

## Phase Breakdown

Phase lists are plan work-items, not live checklists — progress is
tracked in the linked tasks file.

Test-first throughout (constitution Principle VII): each code item starts
with a test that fails, then the code. Tiers: Vitest unit tests
(`*.test.ts`), Playwright component tests (`*.ct.spec.ts`, using the
existing `SettingsModalHarness`, `PlaybackEngineHarness` and `AppHarness`).

### Phase 1: Spec the pick in ui.md

Depends on: —. Delivers: ui.md describes pick mode, so the code phases
build against a written spec. Documentation only, no test.

- `[artifacts: ui]` Settings › Playback: each Measure input gets the
  "pick from the tab" button, its accessible names, its disabled states
  and hint; picking fills the input and doesn't Set. Add a "Pick from the
  tab" paragraph after "Bars, not ticks": the bar a click picks is the
  clicked beat's written bar number (first-pass rule applies on Set, as
  for typing), picking never seeks, the Menu hides and comes back on the
  same section, and the banner's text and Cancel. Under States: pick mode,
  its cancel triggers, and that it ends when the engine is rebuilt. Under
  Host controls (click-to-seek): a click during a pick picks instead of
  seeking. Under the keyboard notes: Escape cancels a pick; Space is
  inert during one. (This is the artifact work `/ardd-plan` step 3 would
  have applied after confirmation; deferred to this task because nobody
  could confirm it, Open Question 10.)

### Phase 2: Bar-of-beat rule and the pick controller

Depends on: —. Delivers: a tested, UI-free pick controller and the shared
`barOfBeat` helper.

- Test, then add `barOfBeat(beat)` to `bar-tick.ts`: bar 1 for a beat in
  the first master bar; the right number for a beat in a repeated bar
  (the written number, not the pass); built from a real score loaded in
  the test, as `bar-tick.test.ts` does today.
- Test, then create `measure-pick.ts`: `startMeasurePick` sets the store
  and resolves with the bar `resolveMeasurePick` gives; `cancelMeasurePick`
  resolves `null` and clears the store; starting a second pick resolves
  the first with `null`; resolving or cancelling with no pick active is a
  no-op.

### Phase 3: Picking in the engine binding

Depends on: Phase 2. Delivers: in a live engine, a click during a pick
resolves the pick with the bar and moves nothing; outside a pick, click
to seek works as before.

- CT test (`PlaybackEngineHarness`, paged view), then the binding change:
  with a pick active and the host stopped, a real mouse click on bar 3's
  first beat (position from `boundsLookup.findBeat(beat)`) resolves the
  pick with 3, leaves `api.tickPosition` where it was, and sends no
  `playback-control` seek.
- CT test: after the pick ends, the host's click-to-seek works again
  (seek-on-click back on, the click broadcast as a seek), and a
  `beatMouseDown` during a pick doesn't leave the seek gate armed (a
  following `isSeek` position event isn't broadcast).
- CT test: a click on empty space during a pick (`beatMouseUp(null)`)
  keeps the pick active.
- CT test, horizontal view (`horizontal-view.ct.spec.ts` setup): the same
  click-to-pick, with the sheet scrolled away from the start.
- CT test: a non-host engine in a pick also resolves with the bar (the
  binding doesn't gate picking on host; the UI does), so the binding
  stays simple if Open Question 3 changes.
- Rebuild test (Principle X): rebuilding the engine during a pick cancels
  it (the promise resolves `null`, the store clears) and the old api's
  `beatMouseUp` listener no longer resolves anything.

### Phase 4: Buttons, hidden Menu and the banner

Depends on: Phase 3. Delivers: the feature end to end for the host, in
both views and on a phone.

- CT test (`SettingsModalHarness`), then `MeasureField` / `PlaybackTab`:
  each of the three Measure inputs has its pick button with the right
  name; it's disabled with the input when no song is loaded, and disabled
  with the Lyrics-part hint when this device shows no tab; non-hosts see
  no pick button.
- CT test, then `PlaybackTab`: a resolved pick puts the bar in the right
  input, focuses it, and sends nothing until Set is clicked; a cancelled
  pick leaves the input as it was, including any typing.
- CT test (`AppHarness`, desktop and phone width), then `Menu` and the
  banner: starting a pick hides the Menu and shows the banner naming the
  field; a pick brings the Menu back on Playback with the value filled;
  on a phone the Menu comes back on the Playback page, not the list, and
  the system back gesture still walks back as before.
- CT test, then the banner's listeners: Escape cancels and doesn't also
  close the Menu; Cancel cancels; a click on the Bar (outside the tab)
  cancels; a click in the tab picks; the listeners are gone once the
  banner hides.
- CT test: Space during a pick neither starts nor pauses playback.
- CT test (horizontal view, phone portrait): the banner's Cancel is
  reachable above the "Turn your phone sideways" overlay.

### Phase 5: Hover highlight

Depends on: Phase 4. Delivers: on mouse and pen, the bar under the
pointer is outlined during a pick. Droppable without affecting Phases
1–4 (Open Question 5).

- CT test, then the overlay: with a pick active, moving the mouse over
  bar 2 shows the highlight over bar 2's `visualBounds` (paged and
  horizontal, the latter after scrolling); it moves to bar 3 with the
  pointer; it's gone when the pick ends; touch input shows none; the
  `pointermove` listener is removed when the pick ends (Principle X).
- `[artifacts: ui]` Add the hover highlight to the "Pick from the tab"
  paragraph, and its color to brand.md's per-theme tables if it doesn't
  reuse an existing token. `[artifacts: brand]`

## Open Questions

Each has a proposed default, used in this draft, and its alternative.

1. **Does picking also press Set?** Default: no, it only fills the input;
   the host still clicks Set, so a mis-click costs nothing. Alternative:
   picking fills and sets in one go (one click fewer, but a wrong bar
   goes straight out to everyone).
   **Answer:** user, 2026-11-30: default.

2. **Does picking also move the cursor (seek)?** Default: no; seek on
   click is switched off for the length of the pick, so a stopped host's
   pick doesn't move everyone. Alternative: the click both seeks and
   picks, as a normal host click does today.
   **Answer:** user, 2026-11-30: default.

3. **Who can pick?** Default: the host only, because only the host has
   Measure inputs. Alternative: non-hosts get a pick too, for a personal
   use such as "show me bar N" (a new feature, not in this plan).
   **Answer:** user, 2026-11-30: default.

4. **How does pick mode look while the Menu is hidden?** Default: a
   banner pinned at the top of the tab, "Click a bar in the tab for the
   Early stop point." with a Cancel button, until the pick ends.
   Alternative: a toast with Cancel (the existing toasts disappear on
   their own, so it would need a sticky variant).
   **Answer:** user, 2026-11-30: default.

5. **Is the bar under the pointer highlighted?** Default: yes, on mouse
   and pen only, built last (Phase 5) so it can be dropped. Alternative:
   no highlight; the banner alone.
   **Answer:** user, 2026-11-30: default.

6. **What cancels a pick?** Default: Escape, the banner's Cancel, a click
   outside the tab (the Bar, the page margins), and a song, part, source
   or view change; a click inside the tab that hits no bar (between
   rows) is ignored and the pick keeps waiting. Alternative: a click
   anywhere that doesn't hit a bar also cancels.
   **Answer:** user, 2026-11-30: default.

7. **Can the host pick during playback?** Default: yes, any time the tab
   is showing (Lobby or Playback, running or not); picking doesn't touch
   playback. Alternative: only while stopped or paused, like
   click-to-seek.
   **Answer:** user, 2026-11-30: default.

8. **What about a host on the Lyrics part, who has no tab?** Default: the
   pick buttons are disabled with the hint "Pick an instrument part to
   pick from the tab." Alternative: hide the buttons for that host.
   **Answer:** user, 2026-11-30: default.

9. **Does it work in the horizontal view?** Default: yes, the same way
   (alphaTab reports the clicked beat there too); in phone portrait the
   tab is covered by the "Turn your phone sideways" overlay, so only
   Cancel works until the phone is turned. Alternative: disable picking
   in the horizontal view.
   **Answer:** user, 2026-11-30: default.

10. **When do the ui.md changes land?** `/ardd-plan` would normally write
    them now, after the user confirms them. Default: they are Phase 1 of
    this plan, done first on the implementation branch. Alternative: the
    user confirms the spec at approval and the changes go into ui.md
    before tasking.
   **Answer:** user, 2026-11-30: default.

11. **Does Space work during a pick?** Default: no, Space stays inert
    while the Menu is open, and the Menu is still open (only hidden)
    during a pick. Alternative: Space pauses or resumes as usual during
    a pick.
   **Answer:** user, 2026-11-30: default.

12. **Do the progress strip's arrow keys work during a pick?**
    (`progress-strip-times-and-seek`.) Default: no, a pick counts like an
    open Menu. Alternative: they seek as usual.
   **Answer:** user, 2026-11-30: default.

13. **Should Start marker get a pick button too?** The feature entry
    names Early stop point and Lobby cursor "and any later ones".
    Default: yes, all three Measure inputs, Start marker included.
    Alternative: only Early stop point and Lobby cursor.
   **Answer:** user, 2026-11-30: default.

Not asked, recorded for the next interactive run: `/ardd-plan` step 5
offers each unsurfaced `DEFECTS.md` entry for accept or decline. With no
one to answer, none were surfaced, so `surfaced-defects` is empty and the
next interactive `/ardd-plan` run offers them all again. One touches this
area: `d1194b81` (Settings › Playback › Early stop point, the "tab content
past" wording).

## Related

- `progress-strip-times-and-seek` (strip click-to-seek, arrow keys seek by
  bar), drafted in parallel; shared pieces above.
- `keyboard-shortcut-discoverabil` (show the app's keyboard shortcuts in
  the UI), being logged on another branch: should list Escape to cancel a
  pick.
- `feedback-settings-playback-and-view-tabs-5d21.md`, the Playback tab's
  layout feedback (F001 Measure labels, F002 layout, F008 Count-in), done
  on 2026-11-28 and referenced by the feature entry.
