---
plan: plan-pick-measure-from-tab-2026-11-30-12fa.md
generated: 2026-11-30
status: in-progress
---

# Tasks

Constitution Principle VII (Test-First Development) applies: each code
task writes its test first and watches it fail, then adds the code that
makes it pass. The pre-commit hook runs typecheck only, so each task lands
as one commit holding its test and its code. Tiers: Vitest unit tests
(`*.test.ts`) and Playwright component tests (`*.ct.spec.ts`).

Feature: `pick-measure-from-tab`. The host fills a Measure input in
Settings › Playback (Start marker, Early stop point, Lobby cursor) by
clicking a bar in the tab. Picking only fills the input (Set is still
needed), never seeks, and is local to the host's device: no server, wire
or datamodel change.

## Phase 1: Spec the pick in ui.md

- [x] T001 [artifacts: ui] Update ui.md (documentation only, no test). Settings › Playback: each of the three Measure inputs gets a "pick from the tab" crosshair button after the input, named "Pick start marker measure from the tab" / "Pick early stop measure from the tab" / "Pick lobby cursor measure from the tab", tooltip "Click a bar in the tab"; disabled with its input and whenever no song is loaded on this device; disabled with the hint "Pick an instrument part to pick from the tab." for a host on the Lyrics part; host only. Add a "Pick from the tab" paragraph after "Bars, not ticks": a click picks the clicked beat's written bar number (the first-pass rule applies on Set, as for typing); picking fills the input and never presses Set; picking never seeks; the Menu hides and comes back on the same section with focus on the input; the banner "Click a bar in the tab for the <Start marker / Early stop point / Lobby cursor>." with Cancel. Under States: pick mode, its cancel triggers (Escape, Cancel, a click outside the tab, the Menu closing, and an engine rebuild: song, audio source, view, or a switch to or from the Lyrics part), and that a click inside the tab that hits no bar keeps waiting; allowed in the Lobby and during playback, in both views. Under Host controls (click-to-seek): a click during a pick picks instead of seeking. Keyboard notes: Escape cancels a pick; Space is inert during one.

## Phase 2: Bar-of-beat rule and the pick controller

- [x] T002 [parallel] Create `barOfBeat(beat)` in `client/src/playback/bar-tick.ts`, a small pure exported function (`beat.voice.bar.masterBar.index + 1`), shared with `progress-strip-times-and-seek`. Test first in `bar-tick.test.ts`: bar 1 for a beat in the first master bar; the written number (not the pass) for a beat in a repeated bar.
- [x] T003 [parallel] Create `client/src/playback/measure-pick.ts`: a narrow single-writer store `measurePick` (readable, `{ target: 'start-marker' | 'early-stop' | 'lobby-cursor' } | null`), `startMeasurePick(target): Promise<number | null>`, `resolveMeasurePick(bar)`, `cancelMeasurePick()`. Test first in `measure-pick.test.ts`: start sets the store and resolves with the resolved bar; cancel resolves `null` and clears the store; a second start resolves the first with `null`; resolve or cancel with no pick active is a no-op.

## Phase 3: Picking in the engine binding

- [x] T004 [artifacts: ui] Test first (CT, `PlaybackEngineHarness` paged view; add a `__startMeasurePick` / pick-result hook to the harness): with a pick active and the host stopped, a real mouse click on bar 3's first beat (position from `boundsLookup.findBeat(beat)`) resolves the pick with 3, leaves `api.tickPosition` where it was, and sends no `playback-control` seek. Then change `client/src/session/session-sync-binding.ts`: subscribe to `measurePick`; `canSeek = isHost && status !== 'running' && !picking` (re-evaluated on each pick change); a `beatMouseUp` listener resolves the pick with `barOfBeat(beat)` for a non-null beat.
- [x] T005 Test (CT): after the pick ends, the host's click-to-seek works again (the click broadcast as a seek); a `beatMouseDown` during a pick doesn't arm the seek gate (a following `isSeek` position event isn't broadcast). Make `onBeatMouseDown` skip arming while picking.
- [x] T006 Test (CT): a click on empty space in the tab during a pick keeps the pick active.
- [x] T007 Test (CT, horizontal view, `horizontal-view.ct.spec.ts` setup): the same click-to-pick works with the sheet scrolled away from the start.
- [x] T008 Test (CT): a non-host engine in a pick also resolves with the bar (the binding doesn't gate on host; the UI does).
- [x] T009 Rebuild test (Principle X, CT): rebuilding the engine during a pick (a source, view or song switch; a same-kind part switch does not rebuild) cancels it (the promise resolves `null`, the store clears), and the old api's `beatMouseUp` listener no longer resolves anything. The binding's disposer unsubscribes from `measurePick`, removes the listener and cancels an active pick. (Note: that disposer cleanup landed with T004; the test was confirmed to fail with each half of it commented out.)

## Phase 4: Buttons, hidden Menu and the banner

- [x] T010 [artifacts: ui] Test first (CT, `SettingsModalHarness`), then `MeasureField.svelte` (optional `onPick`, `pickLabel`, `pickDisabled` props rendering a ghost icon-only `Button` with `@lucide/svelte/icons/crosshair`) and `PlaybackTab.svelte`: each of the three Measure inputs has its pick button with the right name; disabled when no song is loaded; disabled with the Lyrics-part hint "Pick an instrument part to pick from the tab." when this device's part is Lyrics; non-hosts see no pick button.
- [x] T011 [artifacts: ui] Test first (CT), then `PlaybackTab.svelte`: a resolved pick puts the bar in the right input, focuses it (after `tick()`), and sends nothing until Set is clicked; a cancelled pick leaves the input as it was, including any typing.
- [x] T012 [artifacts: ui] Test first (CT, `AppHarness`, desktop and phone widths), then `Menu.svelte` (`hidden` while picking, with a `.menu[hidden] { display: none }` rule; Escape ignored while picking; closing the Menu cancels a pick) and a new `client/src/components/MeasurePickBanner.svelte` mounted in `App.svelte`: starting a pick hides the Menu and shows the banner naming the field; a pick brings the Menu back on Playback with the value filled; on a phone the Menu comes back on the Playback page, not the list, and the back gesture still walks back as before.
- [x] T013 [artifacts: ui] Test first (CT), then the banner's listeners (window-level, capture phase, disposed when the banner hides): Escape cancels and doesn't also close the Menu; Cancel cancels; a pointerdown on the Bar (outside the tab and the banner) cancels; a click in the tab picks; the listeners are gone once the banner hides.
- [x] T014 Test (CT): Space during a pick neither starts nor pauses playback. App.svelte's Space guard also reads `measurePick`, so an active pick counts as modal for global keys.
- [x] T015 [artifacts: ui] Test (CT, horizontal view, phone portrait): the banner's Cancel is reachable above the "Turn your phone sideways" overlay.

## Phase 5: Hover highlight

- [x] T016 [artifacts: ui, brand] Test first (CT), then the overlay: with a pick active, moving the mouse over bar 2 shows a highlight over bar 2's `visualBounds` (paged, and horizontal after scrolling); it moves to bar 3 with the pointer; it's gone when the pick ends; touch input shows none; the `pointermove` listener is removed when the pick ends (Principle X). alphaTab fires `beatMouseMove` only with a button held and its selection highlight belongs to range selection, so this is a small custom overlay (Principle V).
- [x] T017 [artifacts: ui, brand] Add the hover highlight to ui.md's "Pick from the tab" paragraph, and its color to brand.md's per-theme tables if it doesn't reuse an existing token (documentation only). (Note: the highlight reuses the existing `--focus` token, so brand.md needed no change.)
