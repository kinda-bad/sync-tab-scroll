import type { AlphaTabApi } from '@coderline/alphatab';
import type * as at from '@coderline/alphatab';
import * as atLib from '@coderline/alphatab';
import { PlayerMode } from '@coderline/alphatab';
import { get } from 'svelte/store';
import type { CatalogSong, Session } from '@sync-tab-scroll/shared';
import { createTabRenderer, setTheme, switchTrack } from '../tab/tab-renderer';
import { themePreference, type Theme } from '../preferences/theme';
import { audibleMetronome, soundMuted, trackMute } from '../preferences/preferences';
import { onChange } from '../preferences/persisted';
import { createHeadlessPlayer } from './headless-player';
import { reportAssetReadiness, warmUpAudioOutput } from './readiness';
import { applySoundMuted } from './sound-mute';
import { installCountInCursorGuard } from './playback-sync';
import { clientStore } from '../session/store';
import { playbackPosition } from './playback-position';
import type { WsClient } from '../session/ws-client';
import { barTickMap, barTickMapFromScore } from './bar-tick';
import { bindSongClock } from './song-clock-binding';
import { driveBeatWidget } from './beat-widget-driver';
import { fitHorizontalView } from '../tab/horizontal-fit';
import { mountEngineLyrics } from '../lyrics/engine-lyrics';
import { bindSessionSync, type SessionSyncBinding } from '../session/session-sync-binding';
import { installPickHover } from '../tab/pick-hover';

/**
 * The playback engine: one alphaTab instance (visible renderer or headless
 * player) per participant, rebuilt on a song, part kind, audio source or
 * layout change. This module builds it and owns its lifetime; each concern
 * it runs is its own module returning a disposer, all run by
 * `destroyEngine` (constitution Principle X):
 *
 * - session-sync-binding.ts: drift correction, seeks, the tick report;
 * - engine-lyrics.ts: the lyrics ticker, band or full sheet;
 * - beat-widget-driver.ts: the Bar's beat widget;
 * - horizontal-fit.ts: the horizontal view's staff fit and cursor parking;
 * - song-clock-binding.ts: the bar map, its beats and the song clock;
 * - the personal preferences it follows (below).
 */

export interface EngineContainers {
  tabContainer: HTMLElement;
  overlayContainer: HTMLElement;
  fullLyricsEl: HTMLElement;
  /** The horizontal view's band the one-line staff scrolls inside (feature horizontal-scroll-view). Required for the horizontal view; without it the engine falls back to the paged view. */
  tabScrollEl?: HTMLElement;
}

interface EngineState {
  api: AlphaTabApi;
  /**
   * Which catalog song this engine instance loaded — the missing identity
   * behind feedback F001 (song-switch stale-score race): without it, a host
   * "Change song" re-invoked ensurePlaybackEngine with the NEW song but the
   * early-return ladder matched on part kind/track index alone, so the old
   * api (old score, old lyrics overlay, old synth MIDI) survived and Start
   * played the OLD song until a refresh. A differing songId now tears the
   * engine down and rebuilds from scratch, same as the lyrics-part
   * kind-change path.
   */
  songId: string;
  /**
   * The session audio source this engine was built for (datamodel.md
   * Session.playbackSource). alphaTab fixes `playerMode` at construction, so a
   * source switch needs a full teardown/rebuild — the same trigger shape as a
   * song change (infrastructure.md), reusing that path rather than a parallel
   * one (T015).
   */
  playbackSource: Session['playbackSource'];
  /** Whether this engine was built for the horizontal view (personal preference, feature horizontal-scroll-view). alphaTab fixes the layout's scroll element at construction, so a switch rebuilds, like a source switch. */
  horizontal: boolean;
  /** The horizontal view's tab band (EngineContainers.tabScrollEl), where the early-stop scrim goes. */
  tabScrollEl?: HTMLElement;
  /**
   * Every disposer of this engine's parts — the session binding, the lyrics
   * display, the beat widget driver, the horizontal fit, the preference
   * subscriptions — run by destroyEngine (constitution Principle X).
   */
  disposers: (() => void)[];
  isLyricsPart: boolean;
  trackIndex: number;
  /** The session binding's host seek (session-sync-binding.ts), for the position strip and arrow keys. */
  seekAsHost?: SessionSyncBinding['seekAsHost'];
  /** Only populated for the visible (non-lyrics-part) renderer, once its scoreLoaded fires — needed by switchTrack to re-render a different track without reloading the GP file. */
  score?: at.model.Score;
  theme: Theme;
  scoreLoaded: boolean;
  /**
   * Whether the container was actually visible (non-zero `clientWidth`) at
   * the moment `scoreLoaded` fired — `tab-renderer.ts`'s own unconditional
   * `api.render()` there silently no-ops if it wasn't (alphaTab's native
   * `ResizeObserver`-driven `triggerResize()` does not reliably self-heal
   * this in practice — confirmed empirically, not assumed, via
   * `playback-engine.ct.spec.ts`'s "recovers from scoreLoaded firing while
   * the container is still hidden" regression test). `renderNowVisible()`
   * uses this (not just `scoreLoaded` itself) to know whether it still owes
   * the engine a real render.
   */
  renderedWhileVisible: boolean;
}

let state: EngineState | undefined;

/**
 * The host's early-stop tick (Session.earlyStopTick), as last told by
 * App.svelte. Module-level, not per engine, so an engine built after the
 * host set it still shows it. Only the horizontal view draws it here (the
 * paged view's scrim is App.svelte's own).
 */
let earlyStopTick: number | null = null;

/**
 * Creates the alphaTab/headless instance the moment a participant's part is
 * known (song selected + selectedPart set) — in the Lobby, not on
 * Playback.svelte mount — so per-participant loading/readiness (ui.md) can
 * actually resolve before the host starts playback. A later call (the
 * participant changed their part) re-renders the new track on the existing
 * engine instead of a no-op — previously this short-circuited
 * unconditionally on any second call, so the picker's "selected" state
 * changed but the rendered tab never did. Switching to/from the special
 * 'lyrics' part changes engine kind entirely (visible renderer vs. headless
 * player), so that case tears down and recreates from scratch instead.
 */
export function ensurePlaybackEngine(
  containers: EngineContainers,
  wsClient: WsClient,
  song: CatalogSong,
  trackIndex: number,
  isLyricsPart: boolean,
  playbackSource: Session['playbackSource'] = 'synth',
  barsPerRow: number | null = null,
  horizontalView = false,
): void {
  const horizontal = horizontalView && (isLyricsPart || containers.tabScrollEl != null);
  if (state) {
    if (
      state.songId !== song.id ||
      state.isLyricsPart !== isLyricsPart ||
      state.playbackSource !== playbackSource ||
      state.horizontal !== horizontal
    ) {
      // Song changed, engine kind changed, or the session's audio source
      // changed: the loaded score, lyrics overlay/lrc DOM, and synth/backing
      // state all belong to the old configuration — and alphaTab fixes
      // playerMode at construction, so a source switch can't be mutated live.
      // Tear down and rebuild rather than reloading in place (F001, T015).
      destroyEngine();
    } else if (!isLyricsPart && state.trackIndex !== trackIndex) {
      if (state.score) switchTrack(state.api, state.score, trackIndex);
      state.trackIndex = trackIndex;
      return;
    } else {
      return;
    }
  }

  wsClient.send({ type: 'readiness-update', readiness: 'loading' });

  // The personal theme preference (theme.ts), which the document palette
  // follows too; later changes re-theme the live tab (below).
  const theme = get(themePreference);

  // Recording mode plays the song's operator-supplied backing track instead of
  // the synth (datamodel.md Session.playbackSource); playerMode is fixed at
  // construction, which is why a source change rebuilds the engine (above).
  const isRecording = playbackSource === 'recording';
  const recording = isRecording
    ? { playerMode: PlayerMode.EnabledBackingTrack, recordingPath: song.recordingPath ?? undefined, syncPoints: song.syncPoints ?? undefined }
    : undefined;
  const api = isLyricsPart
    ? createHeadlessPlayer(song.gpFilePath, trackIndex, recording)
    : createTabRenderer({
        container: containers.tabContainer,
        gpFilePath: song.gpFilePath,
        trackIndex,
        theme,
        barsPerRow,
        horizontalScrollElement: horizontal ? containers.tabScrollEl : undefined,
        ...recording,
      });

  // The audible metronome is a personal preference (ui.md Settings › Audio,
  // preferences.ts), not session state: applied at creation and on every
  // later change (the subscription below).
  api.metronomeVolume = get(audibleMetronome) ? 1 : 0;
  applySoundMuted(api, get(soundMuted));

  // Keeps the beat cursor still while the count-in bar plays (see the
  // guard's own doc comment). Installed for the headless engine too — it has
  // no cursor DOM, so the handler simply never gets invoked there. Skipped in
  // recording mode (T016): there is no synth count-in against a backing track,
  // so the guard has nothing to protect against.
  if (!isRecording) installCountInCursorGuard(api);

  // Every Start scrolls to the cursor, the first one too (ui.md "Cursor
  // follow on Start"). alphaTab skips a follow scroll to the row it last
  // scrolled to, and a render after the tick cache exists records the
  // parked cursor's row as scrolled even while stopped; if the page moves
  // after that (the Lobby's content goes at Start, the user scrolls), the
  // first Start's row is not scrolled to until the next row. (After a Start
  // and Stop the memo holds a later row, so the second Start worked.)
  // scrollToCursor() force-scrolls and clears the memo, as alphaTab itself
  // does on a pause.
  api.playerStateChanged.on((e) => {
    if (e.state === atLib.synth.PlayerState.Playing) api.scrollToCursor();
  });

  const engineState: EngineState = {
    api,
    songId: song.id,
    playbackSource,
    horizontal,
    tabScrollEl: horizontal ? containers.tabScrollEl : undefined,
    disposers: [],
    isLyricsPart,
    trackIndex,
    theme,
    scoreLoaded: false,
    renderedWhileVisible: isLyricsPart,
  };
  state = engineState;

  if (horizontal && !isLyricsPart) {
    engineState.disposers.push(fitHorizontalView(api, containers.tabScrollEl!));
    api.postRenderFinished.on(() => placeEarlyStopScrim());
    // The scrim needs the tick cache, which may arrive after the first render.
    api.midiLoad.on(() => placeEarlyStopScrim());
  }

  // Personal preferences this engine follows live (preferences.ts, theme.ts;
  // constitution Principle I): the stores are the source, nothing pairs a
  // save with an apply.
  engineState.disposers.push(
    onChange(audibleMetronome, (enabled) => {
      api.metronomeVolume = enabled ? 1 : 0;
    }),
    onChange(soundMuted, (muted) => applySoundMuted(api, muted)),
    onChange(themePreference, (next) => {
      if (next === engineState.theme) return;
      engineState.theme = next;
      if (!isLyricsPart) setTheme(api, next);
    }),
  );

  // T019/T020 (infrastructure.md Tab Rendering): pre-warm the AudioContext
  // as soon as the api exists, well before the "Start" button's own
  // play()-triggered activation — avoids the audio engine's first callback
  // (context creation/resume) happening for the first time exactly when
  // playback is expected to start. `api.player` isn't guaranteed to exist
  // synchronously right after construction (alphaTab initializes it
  // asynchronously), so also warm up on `playerReady` — `activate()` is
  // idempotent, calling it twice is harmless.
  warmUpAudioOutput(api);
  api.playerReady.on(() => warmUpAudioOutput(api));
  // The recording's <audio> element only exists once the player is ready.
  api.playerReady.on(() => applySoundMuted(api, get(soundMuted)));

  reportAssetReadiness(wsClient, api, { recording: playbackSource === 'recording' });

  // The engine is created (and its first render fires) while still in the
  // Lobby, with the tab container hidden via `display:none` (T011c) —
  // alphaTab skips that render ("width=0, element invisible") and never
  // re-renders on its own once the container is shown. Track load state so
  // `renderNowVisible` can force a real render once the Playback view
  // actually shows the container. Also captures the loaded score itself so
  // a later part switch can re-render a different track (switchTrack)
  // without reloading the GP file, and snapshots whether the container was
  // actually visible *at this exact moment* — `scoreLoaded` becoming `true`
  // doesn't by itself mean a real (non-zero-width) render happened.

  let tracksMuteBound = false;
  api.scoreLoaded.on((score) => {
    engineState.scoreLoaded = true;
    engineState.score = score;
    // Bars for the Settings modal's bar inputs (bar-tick.ts): written bar
    // starts until the MIDI exists, then the playback order (song-clock-binding.ts).
    if (!api.tickCache) barTickMap.set(barTickMapFromScore(score));
    if (!isLyricsPart) engineState.renderedWhileVisible = containers.tabContainer.clientWidth > 0;

    // Personal "mute this part" preference (ui.md Settings › Audio,
    // preferences.ts `trackMute`), applied at load time so a participant's
    // previously-muted parts stay muted across a reload/rejoin, then on
    // every later change. Deferred until here since changeTrackMute needs
    // real Track objects that don't exist before scoreLoaded fires. Every
    // participant's instance plays the full mix whichever part it renders,
    // so this only silences a track locally. A part the band doesn't play
    // (`CatalogPart.unused`) starts muted until this device sets it, read
    // from the session's parts, the ones Settings › Audio lists, so the two
    // agree even if `meta.json` changed after the song was picked.
    if (!tracksMuteBound) {
      tracksMuteBound = true;
      const session = get(clientStore).session;
      const parts = session?.selectedSong === song.id ? session.availableParts : song.parts;
      for (const track of score.tracks) {
        const muted = trackMute(song.id, track.index, parts);
        if (get(muted)) api.changeTrackMute([track], true);
        engineState.disposers.push(onChange(muted, (m) => api.changeTrackMute([track], m)));
      }
    }

    markEngineReadyIfComplete();
  });

  const sync = bindSessionSync(api, wsClient, song);
  engineState.seekAsHost = sync.seekAsHost;
  engineState.disposers.push(
    mountEngineLyrics(api, song, containers, { isLyricsPart, horizontal }),
    driveBeatWidget(api, { countIn: !isRecording }),
    sync.dispose,
    // The bar map with its beats and clock, playback order (song-clock-binding.ts).
    bindSongClock(api),
  );
  // A pick from the tab outlines the bar under the pointer (no staff, no
  // highlight, on the Lyrics part).
  if (!isLyricsPart) engineState.disposers.push(installPickHover(api, containers.tabContainer));

  // The position strip's current tick (playback-position.ts): a purely
  // local "where is my own view" readout, not gated on host/session role —
  // each participant's own instance advances independently, consistent with
  // how the cursor itself works. In recording mode alphaTab reports synth
  // time here, so the strip derives times from the tick through the song
  // clock, never from `e.currentTime`.
  const onPosition = (e: atLib.synth.PositionChangedEventArgs) => playbackPosition.set(e.currentTick);
  api.playerPositionChanged.on(onPosition);
  engineState.disposers.push(() => api.playerPositionChanged.off(onPosition));
}

/** Destroys the live engine (stopping any playback) and resets the store's engineReady flag so the loading indicator reappears for the next engine. */
function destroyEngine(): void {
  if (!state) return;
  state.tabScrollEl?.querySelector('.hview-early-stop')?.remove();
  for (const dispose of state.disposers) dispose();
  state.api.destroy();
  state = undefined;
  barTickMap.set(null);
  clientStore.update((s) => (s.engineReady ? { ...s, engineReady: false } : s));
}

/**
 * Tears the engine down the moment the session's selectedSong no longer
 * matches what it has loaded (feedback F001) — called reactively from
 * App.svelte on every selectedSong change. This covers the window where the
 * host has changed songs but this participant hasn't re-picked a part yet
 * (the server clears selectedPart on song change, so ensurePlaybackEngine's
 * own song-identity teardown wouldn't run until a part is chosen): without
 * this, a Start landing in that window would play the OLD song's still-loaded
 * score. No-op when the engine already matches (or none exists).
 */
export function dropEngineIfSongChanged(songId: string): void {
  if (state && state.songId !== songId) destroyEngine();
}

/**
 * Forces a real alphaTab render once the tab container is actually shown
 * (App.svelte calls this once, right after the container becomes visible).
 * No-op for a lyrics-part participant (no visible tab canvas). If the score
 * hasn't loaded yet, this is a no-op too — but only because the engine's own
 * `scoreLoaded` handler will still fire later and, per its own
 * `renderedWhileVisible` check, render for real at that point (the
 * container is already visible by then). If the score *has* already loaded
 * — including the narrow-window case where `scoreLoaded` fired while the
 * container was still hidden, silently no-opping its own render — this is
 * the one remaining place that owes the engine a real render, so it forces
 * one whenever `renderedWhileVisible` is false, not only when `scoreLoaded`
 * itself hasn't fired yet (self-healing rather than order-dependent).
 */
export function renderNowVisible(): void {
  if (!state || state.isLyricsPart) return;
  if (state.scoreLoaded && !state.renderedWhileVisible) {
    state.renderedWhileVisible = true;
    state.api.render();
    markEngineReadyIfComplete();
  }
}

/**
 * Flips `clientStore.engineReady` once this participant's own tab/lyrics
 * have actually rendered (T009, tasks-session-lifecycle-836f) — `scoreLoaded`
 * plus, for an instrument part, a real render having happened while visible
 * (`renderedWhileVisible`). Read by `Playback.svelte`'s loading indicator;
 * distinct from the cross-participant `Participant.readiness` broadcast
 * (which also folds in SoundFont load and is a different concern — see
 * `ClientState.engineReady`'s doc comment in store.ts).
 */
function markEngineReadyIfComplete(): void {
  if (state && state.scoreLoaded && state.renderedWhileVisible) {
    clientStore.update((s) => (s.engineReady ? s : { ...s, engineReady: true }));
  }
}

/** Test-only accessor — not used by app code. Exposes the module's private engine state (specifically its alphaTab `api`) so component tests can assert on real drift-correction/Spotlight-mode/seek behavior without duplicating the wiring. */
export function __getEngineStateForTesting(): { api: AlphaTabApi; scoreLoaded: boolean } | undefined {
  return state;
}

/**
 * Test-only accessor for e2e specs (T019, tasks-recording-drift-foundation)
 * — the production bundle has no other window-reachable handle on the
 * engine, so e2e (real preview build, real browser context, no test-harness
 * component) needs a minimal read-only surface to assert real separation
 * between two independently-driven participant pages. Mirrors exactly how
 * `RecordingDriftHarness.svelte` (T001) reaches ground truth: in recording
 * mode, `api.tickPosition` tracks the backing track's own
 * `HTMLAudioElement.currentTime` to ±5ms (infra.md), not the synth's
 * scheduled position, so the audio element's `currentTime` — not
 * `tickPosition` — is the trustworthy separation signal this returns.
 * Wired onto `window` unconditionally from main.ts (not env-gated): it's a
 * read-only snapshot, not a control surface, so shipping it in production
 * carries no behavioral or security risk.
 */
export function __getPlaybackPositionForE2E(): { tickPosition: number; audioCurrentTimeMs: number | null } | undefined {
  if (!state) return undefined;
  const audioEl = (state.api.player?.output as unknown as { audioElement?: HTMLAudioElement } | undefined)?.audioElement;
  return { tickPosition: state.api.tickPosition, audioCurrentTimeMs: audioEl ? audioEl.currentTime * 1000 : null };
}

/**
 * Seeks the live engine as the host (progress-strip-times-and-seek): the
 * position strip's click and the arrow keys. The binding checks host,
 * status and readiness; no-op without an engine. Returns whether it seeked.
 */
export function seekAsHost(tick: number): boolean {
  return state?.seekAsHost?.(tick) ?? false;
}

/**
 * The early-stop point in the horizontal view (feature horizontal-scroll-view,
 * ui.md): everything from the stop beat onward is dimmed, in the scrolled
 * sheet itself, so the dim edge passes the playhead exactly where playback
 * will stop. The stop itself is the server's (playback-tick-report.ts).
 */
export function setEngineEarlyStop(tick: number | null): void {
  earlyStopTick = tick;
  placeEarlyStopScrim();
}

function placeEarlyStopScrim(): void {
  const scroll = state?.tabScrollEl;
  let scrim = scroll?.querySelector<HTMLElement>('.hview-early-stop') ?? null;
  const api = state?.api;
  const lookup = earlyStopTick !== null && state?.horizontal && api?.tickCache ? api.tickCache.findBeat(new Set([state.trackIndex]), earlyStopTick) : null;
  const bounds = lookup?.beat ? api?.boundsLookup?.findBeat(lookup.beat) : null;
  if (!scroll || !bounds) {
    scrim?.remove();
    return;
  }
  if (!scrim) {
    scrim = document.createElement('div');
    scrim.className = 'hview-early-stop';
    scrim.setAttribute('aria-hidden', 'true');
    scroll.appendChild(scrim);
  }
  scrim.style.left = `calc(var(--hview-playhead) + ${bounds.onNotesX}px)`;
  scrim.style.width = `${Math.max(0, api!.canvasElement.width - bounds.onNotesX)}px`;
}

/**
 * Applies a bars-per-row change to the live tab (ui.md Settings › View,
 * feedback-settings-playback-and-view-tabs-5d21 F004: everyone follows the
 * host's layout live, and a personal change shows at once): alphaTab's own
 * `display.barsPerRow` (-1 is Auto) plus `updateSettings()`/`render()`, the
 * same idiom as the horizontal view's scale fit (Principle V), with no engine
 * rebuild. No-op without a visible paged renderer: the Lyrics part has no
 * staff and the horizontal view has no rows.
 */
export function setEngineBarsPerRow(barsPerRow: number | null): void {
  if (!state || state.isLyricsPart || state.horizontal) return;
  const value = barsPerRow ?? -1;
  if (state.api.settings.display.barsPerRow === value) return;
  state.api.settings.display.barsPerRow = value;
  state.api.updateSettings();
  if (state.scoreLoaded) state.api.render();
}
