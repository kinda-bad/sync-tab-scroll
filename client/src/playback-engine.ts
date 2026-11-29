import type { AlphaTabApi } from '@coderline/alphatab';
import type * as at from '@coderline/alphatab';
import { PlayerMode } from '@coderline/alphatab';
import { playbackOrderOf, unrollSyllables, type CatalogSong, type PassLyricLine, type PlacedSyllable, type PlaybackOrder, type Session } from '@sync-tab-scroll/shared';
import { createTabRenderer, isTheme, setTheme, switchTrack, type Theme } from './tab-renderer';
import { loadStoredAudibleMetronome } from './metronome-preference';
import { loadStoredTrackMute } from './track-mute-preference';
import { createHeadlessPlayer } from './headless-player';
import { walkLyricBeats, walkLyricBeatsFromRawLine, groupIntoLines, groupPlacedIntoLines } from './lyrics-beat-walk';
import { createLyricsOverlay, type LyricsOverlay } from './lyrics-overlay';
import { createHorizontalLyricsBand } from './horizontal-lyrics-band';
import type { LyricsTickerFontSize } from './lyrics-ticker-font-size-preference';
import type { LyricsTickerPosition } from './lyrics-ticker-position-preference';
import type { LyricsTickerAnchor, LyricsTickerScroll } from './lyrics-ticker-motion-preference';
import type { MeasureMarkers } from './lyrics-measure-markers-preference';
import { parseLrc, type LrcLine } from './lrc-parser';
import { findLyricGaps, playbackMeasureBoundaries, type LyricGap } from './lyrics-gap-timing';
import { lrcToTabTime } from './lrc-time-base';
import { lyricLineDisplayText } from './lyric-line-text';

interface GapIndicatorHandle {
  gap: LyricGap;
  lineEl: HTMLElement;
  dotEls: HTMLElement[];
  drainEl: HTMLElement;
}
import { reportAssetReadiness, waitUntilReady, warmUpAudioOutput } from './readiness';
import { correctDrift, applyPlaybackSettings, installCountInCursorGuard } from './playback-sync';
import { clientStore } from './store';
import type { WsClient } from './ws-client';
import { debounce } from './debounce';
import { writable } from 'svelte/store';
import * as atLib from '@coderline/alphatab';
import { beatAtTick, beatDurationMs } from './beat-clock';
import { createDefaultStartSeeder, defaultStartTick } from './default-start';
import { barTickMap, barTickMapFromLookup, barTickMapFromScore } from './bar-tick';
import { loadStoredLyricsVisible } from './lyrics-visible-preference';

/** Beat state feeding the Bar's beat widget (ui.md Count-In & Metronome Beat Widget) — real beat boundaries, never a fixed-interval timer. */
export interface BeatWidgetState {
  phase: 'count-in' | 'playing' | 'idle';
  beatInBar: number;
  beatCount: number;
  barNumber: number;
  beatDurationMs: number;
}

const IDLE_BEAT_STATE: BeatWidgetState = { phase: 'idle', beatInBar: 1, beatCount: 4, barNumber: 1, beatDurationMs: 500 };

export const beatWidgetState = writable<BeatWidgetState>(IDLE_BEAT_STATE);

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
  /** Stops the horizontal view's band observer. */
  disposeHorizontal?: () => void;
  /** Releases this engine's store subscription and timers (constitution Principle X), run by destroyEngine. */
  disposers: (() => void)[];
  overlay?: LyricsOverlay;
  isLyricsPart: boolean;
  trackIndex: number;
  /** Only populated for the visible (non-lyrics-part) renderer, once its scoreLoaded fires — needed by switchTrack to re-render a different track without reloading the GP file. */
  score?: at.model.Score;
  theme: Theme;
  showOverlay: boolean;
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

/** How far a seek event's tick may sit from the tick this module just assigned and still count as that assignment's echo (see the seek-broadcast listener). */
const PROGRAMMATIC_SEEK_TOLERANCE_TICKS = 10;

/**
 * One start-marker seeder for the page, not per engine
 * (per-song-default-start-point): an engine rebuild for a part or audio-source
 * switch must not re-seek over a position the host already moved.
 */
const seedDefaultStart = createDefaultStartSeeder();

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

  // Mirrors main.ts's own `loadStoredTheme() ?? 'dark'` fallback — both
  // agree dark is the default absent any preference. Read directly off the
  // document rather than importing from theme.ts, which already imports
  // setEngineTheme from this module (a reverse import here would be circular).
  const datasetTheme = document.documentElement.dataset.theme;
  const theme: Theme = isTheme(datasetTheme) ? datasetTheme : 'dark';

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

  // Metronome is a client-local personal preference (ui.md Preferences
  // tab), not session state — applied once at creation and thereafter via
  // setEngineMetronome() when the user toggles it.
  api.metronomeVolume = loadStoredAudibleMetronome() ? 1 : 0;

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

  // The horizontal view keeps the cursor on the fixed playhead while stopped
  // too: after each render, and after every seek that isn't playback's own
  // (the start marker's park, Spotlight, the host's click-to-seek), the
  // sheet scrolls so the parked beat sits under the playhead. alphaTab
  // itself only scrolls while playing. Two frames later, so alphaTab has
  // moved its cursor to the new beat first (it does so on its own frame).
  let disposeHorizontal: (() => void) | undefined;
  if (horizontal && !isLyricsPart) {
    const scrollToCursorSoon = () => requestAnimationFrame(() => requestAnimationFrame(() => api.scrollToCursor()));
    api.postRenderFinished.on(scrollToCursorSoon);
    // Fit the staff to the tab band's height, both ways: on a phone in
    // landscape the band is short, and a staff taller than it would need
    // scrolling up and down; on a larger screen the staff grows to use the
    // band instead of sitting small in the middle of it. Between 60% and
    // 300% of the starting scale, re-fitted after each render and whenever
    // the band resizes (a phone
    // turned from portrait, where the engine is often built under the
    // rotate prompt; alphaTab's horizontal layout doesn't re-render on a
    // resize). A change under 0.02 is ignored, so a fit can't loop.
    const tabScrollEl = containers.tabScrollEl!;
    const baseScale = api.settings.display.scale;
    const minScale = baseScale * 0.6;
    const maxScale = baseScale * 3;
    const fitStaffToBand = () => {
      const staffHeight = api.canvasElement.height;
      const room = tabScrollEl.clientHeight;
      if (staffHeight <= 0 || room <= 0) return;
      const current = api.settings.display.scale;
      const scale = Math.min(maxScale, Math.max(minScale, current * (room / staffHeight) * 0.98));
      if (Math.abs(scale - current) < 0.02) return;
      api.settings.display.scale = scale;
      api.updateSettings();
      api.render();
    };
    api.postRenderFinished.on(fitStaffToBand);
    const refitOnResize = debounce(() => {
      if (state?.api === api) fitStaffToBand();
    }, 150);
    const bandObserver = new ResizeObserver(() => refitOnResize());
    bandObserver.observe(tabScrollEl);
    disposeHorizontal = () => bandObserver.disconnect();
    api.postRenderFinished.on(() => placeEarlyStopScrim());
    // The scrim needs the tick cache, which may arrive after the first render.
    api.midiLoad.on(() => placeEarlyStopScrim());
    api.playerPositionChanged.on((e) => {
      if (e.isSeek && api.playerState !== atLib.synth.PlayerState.Playing) scrollToCursorSoon();
    });
  }

  state = {
    api,
    songId: song.id,
    playbackSource,
    horizontal,
    tabScrollEl: horizontal ? containers.tabScrollEl : undefined,
    disposeHorizontal,
    disposers: [],
    isLyricsPart,
    trackIndex,
    theme,
    showOverlay: loadStoredLyricsVisible(),
    scoreLoaded: false,
    renderedWhileVisible: isLyricsPart,
  };
  // A fresh engine starts with the stored Show lyrics setting (Settings ›
  // Lyrics, lyrics-visible-preference.ts; default shown), mirrored into the
  // store so a stale value from a previous song/session never lingers (T004).
  const initialOverlay = state.showOverlay;
  clientStore.update((s) => (s.lyricsOverlayVisible === initialOverlay ? s : { ...s, lyricsOverlayVisible: initialOverlay }));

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
  api.midiLoad.on(() => {
    if (api.tickCache) barTickMap.set(barTickMapFromLookup(api.tickCache));
  });

  api.scoreLoaded.on((score) => {
    state!.scoreLoaded = true;
    state!.score = score;
    // Bars for the Settings modal's bar inputs (bar-tick.ts): written bar
    // starts until the MIDI exists, then the playback order below.
    if (!api.tickCache) barTickMap.set(barTickMapFromScore(score));
    if (!isLyricsPart) state!.renderedWhileVisible = containers.tabContainer.clientWidth > 0;

    // Personal "mute this part" preference (ui.md Preferences tab,
    // track-mute-preference.ts), applied at load time so a participant's
    // previously-muted parts stay muted across a reload/rejoin — mirrors
    // how metronomeVolume is applied at engine creation, but deferred until
    // here since changeTrackMute needs real Track objects that don't exist
    // before scoreLoaded fires.
    for (const track of score.tracks) {
      if (loadStoredTrackMute(song.id, track.index)) {
        state!.api.changeTrackMute([track], true);
      }
    }

    markEngineReadyIfComplete();
  });

  if (!isLyricsPart && song.lyricsTrackIndex !== null && song.lyricsLineIndex !== null && song.lyricLineBreaks) {
    const lyricsTrackIndex = song.lyricsTrackIndex;
    const lyricsLineIndex = song.lyricsLineIndex;
    const lyricLineBreaks = song.lyricLineBreaks;
    // Built on midiLoad, not scoreLoaded: syllables and measure markers go
    // on the playback timeline (repeats expanded, infrastructure.md In-Tab
    // Lyrics Overlay), and alphaTab's playback order (`api.tickCache`) only
    // exists once the MIDI is generated. Once per engine: a later MIDI
    // regeneration plays the same score in the same order.
    api.midiLoad.on(() => {
      const score = api.score;
      const tickCache = api.tickCache;
      if (state!.overlay || !score || !tickCache) return;
      const { placed, order } = placeSongLyrics(song, score, tickCache, lyricsTrackIndex, lyricsLineIndex, lyricLineBreaks);
      const measures = playbackMeasureBoundaries(order.plays);
      // The horizontal view's lyrics band (above the tab) replaces the
      // single-line ticker, from the same placed syllable stream; the
      // ticker's scroll modes don't apply to it. No syllables, no band:
      // the tab keeps the whole height.
      if (horizontal && placed.length === 0) return;
      // The song's own lines, one per pass (whole-line mode,
      // lyrics-ticker-scroll-modes); the other modes read them flat.
      state!.overlay = horizontal
        ? createHorizontalLyricsBand(
            api,
            placed.map((s) => ({ text: s.text, at: s.tickPosition })),
            containers.overlayContainer,
            { unit: 'tick', measures, followFontSizePreference: true },
          )
        : createLyricsOverlay(api, groupPlacedIntoLines(placed, lyricLineBreaks, passLineBreaksOf(song)), containers.overlayContainer, { measures });
      state!.overlay.setVisible(state!.showOverlay);
    });
  } else if (isLyricsPart && horizontal) {
    // The Lyrics part in the horizontal view (feature horizontal-scroll-
    // view): the same side-scrolling band, alone and vertically centered,
    // in place of the stacked sheet. From the GP lyric track when the song
    // has one (the in-tab band's syllables, on the playback timeline), else
    // from the `.lrc` lines by time (converted to tab time, as the sheet
    // does). The sheet's gap indicators don't carry over.
    containers.fullLyricsEl.textContent = '';
    if (song.lyricsTrackIndex !== null && song.lyricsLineIndex !== null && song.lyricLineBreaks) {
      const lyricsTrackIndex = song.lyricsTrackIndex;
      const lyricsLineIndex = song.lyricsLineIndex;
      const lyricLineBreaks = song.lyricLineBreaks;
      api.midiLoad.on(() => {
        const score = api.score;
        const tickCache = api.tickCache;
        if (state!.overlay || !score || !tickCache) return;
        const { placed, order } = placeSongLyrics(song, score, tickCache, lyricsTrackIndex, lyricsLineIndex, lyricLineBreaks);
        state!.overlay = createHorizontalLyricsBand(
          api,
          placed.map((s) => ({ text: s.text, at: s.tickPosition })),
          containers.fullLyricsEl,
          { unit: 'tick', measures: playbackMeasureBoundaries(order.plays) },
        );
      });
    } else if (song.lyricsLrc) {
      let lrcScore: at.model.Score | undefined;
      let lrcAll: LrcLine[] | undefined;
      const build = () => {
        if (!lrcScore || !lrcAll || state?.api !== api || state.overlay) return;
        const toTabTime = lrcToTabTime(song, lrcScore);
        const lines = lrcAll.filter((l) => l.text.length > 0).map((l) => ({ text: lyricLineDisplayText(song, l.text), at: toTabTime(l.timeMs) }));
        state.overlay = createHorizontalLyricsBand(api, lines, containers.fullLyricsEl, { unit: 'ms' });
      };
      fetch(song.lyricsLrc)
        .then((res) => res.text())
        .then((content) => {
          lrcAll = parseLrc(content);
          build();
        });
      api.scoreLoaded.on((score) => {
        lrcScore = score;
        build();
      });
    }
  } else if (isLyricsPart && song.lyricsLrc) {
    let lrcLines: LrcLine[] = []; // rendered (real-line-only) list — DOM building + active-line matching, unchanged shape from before this feature.
    let lineEls: HTMLElement[] = [];
    let activeLineIndex = -1;
    let gapScore: at.model.Score | undefined; // Set once the headless instance's scoreLoaded fires (may race the .lrc fetch below).
    let pendingAllLines: LrcLine[] | undefined; // The full (blank-gap-marker-included) parsed list, set once the .lrc fetch resolves — times as written in the .lrc.
    let gaps: LyricGap[] = [];
    let gapIndicators: GapIndicatorHandle[] = [];

    // Matches this codebase's existing prefers-reduced-motion convention
    // (client/src/styles/motifs.css) of gating smooth/animated effects
    // behind the media query rather than always animating.
    const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Sets which line is marked active, moving the `.active` class rather
    // than re-rendering all lines, and scrolls the newly-active line into
    // view. Called both from the synchronous initial-mount population
    // (index 0, "upcoming" line, ui.md) and from each playerPositionChanged
    // tick below — same "one function, two call sites" shape as
    // lyrics-overlay.ts's updateActiveSyllable/centerActiveSyllable split.
    function setActiveLine(index: number): void {
      if (index === activeLineIndex) return;
      if (activeLineIndex >= 0) lineEls[activeLineIndex].classList.remove('active');
      if (index >= 0) {
        const el = lineEls[index];
        el.classList.add('active');
        el.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
      }
      activeLineIndex = index;
    }

    // Gap detection (ui.md "Gap timing indicator") needs both the .lrc's
    // full parsed line list (fetched below) and the headless instance's own
    // loaded score (lyrics-gap-timing.ts's computeGapTiming reads the
    // score's masterBars/tempo data) — these resolve independently and in
    // no guaranteed order, so this is called from both completion points
    // and only actually computes once both are available.
    // Also where the .lrc's times move to tab time (infrastructure.md Lyrics
    // time base): an lrclib .lrc is recording time, converted through the
    // song's sync points, which needs the score. Both the active-line match
    // and the gap indicators read the converted list, never the raw one.
    function tryComputeGaps(): void {
      if (!gapScore || !pendingAllLines) return;
      const toTabTime = lrcToTabTime(song, gapScore);
      const timedLines = pendingAllLines.map((line) => ({ ...line, timeMs: toTabTime(line.timeMs) }));
      lrcLines = timedLines.filter((l) => l.text.length > 0);
      gaps = findLyricGaps(gapScore, timedLines);
      renderGapIndicators();
    }

    // T002 (feedback F006): the 4 count-in dots render as an inline prefix
    // on the upcoming line's own `.lyric-line` text (e.g. "···· Hello
    // there") rather than as a separate element positioned above it —
    // inserted as the line's leading children, ahead of its existing text
    // node, so removing them later (updateGapIndicators) leaves the
    // original text intact. The drain bar stays a separate element,
    // positioned directly above the upcoming line via insertBefore against
    // the *rendered* line list's own DOM nodes (lineEls) — insertBeforeIndex
    // === lineEls.length never occurs since this feature only covers a
    // leading gap or a gap between two real lines (plan: a trailing gap
    // after the last line is out of scope), so a reference node always
    // exists. brand.md: the drain bar carries every theme's class
    // unconditionally (`.gap-drain-tape`/`.gap-drain-led`/`.gap-drain-plain`) — CSS
    // decides which one actually renders per data-theme, same convention as
    // HazardBar's own `.hazard-stripes`/`.led-marquee` pair.
    function renderGapIndicators(): void {
      for (const handle of gapIndicators) {
        handle.dotEls.forEach((dot) => dot.remove());
        handle.drainEl.remove();
      }
      gapIndicators = gaps.map((gap) => {
        const lineEl = lineEls[gap.insertBeforeIndex];

        const dotFrag = document.createDocumentFragment();
        const dotEls = Array.from({ length: 4 }, () => {
          const dot = document.createElement('span');
          dot.className = 'gap-dot';
          dotFrag.appendChild(dot);
          return dot;
        });
        lineEl.insertBefore(dotFrag, lineEl.firstChild);

        const drainEl = document.createElement('div');
        drainEl.className = 'gap-drain gap-drain-tape gap-drain-led gap-drain-plain';
        drainEl.style.setProperty('--gap-fill', '1');
        containers.fullLyricsEl.insertBefore(drainEl, lineEl);

        return { gap, lineEl, dotEls, drainEl };
      });
    }

    // Lights each gap's dots in turn as its beat timestamps are reached, and
    // continuously shrinks its drain bar's --gap-fill from 1 (gap start) to
    // 0 (gap end) — same custom-property mechanism as HazardBar's
    // --hazard-fill, on this separate element (brand.md: not a second
    // HazardBar instance).
    // T001 (feedback F003/F004): a gap's indicator (drain bar + dots) is
    // frozen in place forever once its gap fully elapses unless removed
    // here — the DOM node otherwise just sits there, fully drained/dotted,
    // for the rest of the song. Removed from both the DOM and the tracked
    // `gapIndicators` array (not just hidden) once `currentTimeMs` passes
    // `gap.endMs`, mirroring `renderGapIndicators`'s own removal shape.
    function updateGapIndicators(currentTimeMs: number): void {
      gapIndicators = gapIndicators.filter(({ gap, dotEls, drainEl }) => {
        if (currentTimeMs > gap.endMs) {
          dotEls.forEach((dot) => dot.remove());
          drainEl.remove();
          return false;
        }
        return true;
      });

      for (const { gap, dotEls, drainEl } of gapIndicators) {
        const totalMs = gap.endMs - gap.startMs;
        const fill = totalMs > 0 ? Math.max(0, Math.min(1, (gap.endMs - currentTimeMs) / totalMs)) : 0;
        drainEl.style.setProperty('--gap-fill', String(fill));

        let activeDot = -1;
        for (let i = 0; i < gap.timing.beatTimestampsMs.length; i++) {
          if (gap.timing.beatTimestampsMs[i] <= currentTimeMs) activeDot = i;
        }
        dotEls.forEach((dot, i) => dot.classList.toggle('active', i === activeDot));
      }
    }

    fetch(song.lyricsLrc)
      .then((res) => res.text())
      .then((content) => {
        const allLines = parseLrc(content);
        lrcLines = allLines.filter((l) => l.text.length > 0);
        containers.fullLyricsEl.textContent = '';
        lineEls = lrcLines.map((line) => {
          const el = document.createElement('div');
          el.className = 'lyric-line';
          el.textContent = lyricLineDisplayText(song, line.text);
          containers.fullLyricsEl.appendChild(el);
          return el;
        });
        // T003 (feedback F005): no line is marked active synchronously on
        // load — a prior "upcoming" pre-highlight of line 0 here read as
        // wrong for songs with a leading instrumental gap, since it claimed
        // a line was active before any real playback position confirmed
        // its timestamp had been reached. The sheet is still populated
        // immediately (never blank during an instrumental intro), just
        // with no line highlighted until a genuine playerPositionChanged
        // event below clears one.
        pendingAllLines = allLines;
        tryComputeGaps();
      });

    api.scoreLoaded.on((score) => {
      gapScore = score;
      tryComputeGaps();
    });

    api.playerPositionChanged.on((e) => {
      if (lineEls.length === 0) return;
      // T003 (feedback F005): alphaTab fires an internal playerPositionChanged
      // during setup, well before real playback, with currentTime near/at 0
      // (same pattern as the isSeek internal-event guard elsewhere in this
      // file) — that's not a "genuine" position update confirming a line's
      // timestamp has been reached, so it's ignored here just like the seek
      // listener already ignores its own internal pre-ready events.
      if (!api.isReadyForPlayback) return;
      // T003 (feedback F005): defaults to -1 (no active line) rather than
      // the first line — a real playerPositionChanged event must actually
      // confirm a line's timestamp has been reached before it's marked
      // active. (A first line whose own timestamp is 0 still activates
      // immediately once that genuine event arrives, e.g. `currentTime: 0`.)
      let index = -1;
      for (let i = 0; i < lrcLines.length; i++) {
        if (lrcLines[i].timeMs <= e.currentTime) index = i;
        else break;
      }
      setActiveLine(index);
      updateGapIndicators(e.currentTime);
    });
  }

  // Beat widget feed (ui.md Count-In & Metronome Beat Widget). Playback
  // mode: each real playerPositionChanged tick maps through beat-clock.ts
  // (masterBar numerators + localTempoAtTick) — the store only updates on a
  // beat/bar change, so the widget animates exactly on beat boundaries.
  // Count-in mode: alphaTab suppresses position events for the whole
  // count-in bar (see installCountInCursorGuard's doc comment), so the
  // countdown steps are self-scheduled from the bar's real beat duration
  // (beatDurationMs at the start position) — beat-boundary-derived timing,
  // not a naive fixed interval; the chain is cancelled by the first real
  // position event or a state flip away from Playing.
  let countInTimers: ReturnType<typeof setTimeout>[] = [];
  const cancelCountIn = () => {
    for (const t of countInTimers) clearTimeout(t);
    countInTimers = [];
  };
  api.playerStateChanged.on((e) => {
    // Count-in scheduling is bypassed in recording mode (T016) — the recording's
    // own intro is the count-in, and countInVolume is forced to 0 there anyway.
    if (!isRecording && e.state === atLib.synth.PlayerState.Playing && api.countInVolume > 0 && api.score) {
      const startTick = api.tickPosition;
      const pos = beatAtTick(api.score, startTick);
      const stepMs = beatDurationMs(api.score, startTick);
      beatWidgetState.set({ phase: 'count-in', beatInBar: 1, beatCount: pos.beatCount, barNumber: pos.barNumber, beatDurationMs: stepMs });
      cancelCountIn();
      for (let beat = 2; beat <= pos.beatCount; beat++) {
        countInTimers.push(
          setTimeout(() => {
            beatWidgetState.update((s) => (s.phase === 'count-in' ? { ...s, beatInBar: beat } : s));
          }, (beat - 1) * stepMs),
        );
      }
    } else if (e.state !== atLib.synth.PlayerState.Playing) {
      cancelCountIn();
      beatWidgetState.set(IDLE_BEAT_STATE);
    }
  });
  api.playerPositionChanged.on((e) => {
    if (e.isSeek) return; // programmatic resets/seeks aren't beat boundaries
    if (api.playerState !== atLib.synth.PlayerState.Playing || !api.score) return;
    cancelCountIn();
    const pos = beatAtTick(api.score, e.currentTick);
    beatWidgetState.update((s) =>
      s.phase === 'playing' && s.beatInBar === pos.beatInBar && s.barNumber === pos.barNumber
        ? s
        : { phase: 'playing', ...pos, beatDurationMs: beatDurationMs(api.score!, e.currentTick) },
    );
  });

  // Hazard-bar real playback progress (plan-hazard-bar-progress): a third,
  // narrowly-scoped playerPositionChanged subscription, distinct from the
  // lrc-line-matching and seek-broadcast ones elsewhere in this function.
  // Registered unconditionally (not gated on host/session role) since this
  // is a purely local "how far along is my own view" readout, not a
  // cross-participant sync concern — each participant's own instance
  // already advances independently, consistent with how the cursor itself
  // works.
  api.playerPositionChanged.on((e) => {
    const ratio = e.endTime > 0 ? e.currentTime / e.endTime : 0;
    clientStore.update((s) => ({ ...s, playbackProgress: ratio }));
  });

  // Drift correction + metronome/count-in settings (infrastructure.md) — runs
  // for the lifetime of the engine, not gated on which view is showing.
  // Also gates host-only, paused-only seek (ui.md) and tracks the last tick
  // this subscription applied itself, so the seek listener below can tell a
  // real user seek apart from correctDrift's own programmatic assignment.
  let lastAppliedInteraction: boolean | undefined;
  let lastProgrammaticTick: number | null = null;
  let lastAppliedSpotlightTick: number | null = null;
  // The host's own click while stopped (per-song-default-start-point), held
  // as its local park target until the server echoes it back as
  // playbackState.tickPosition — otherwise correctDrift's stopped park would
  // snap the cursor back to the old position for the length of the debounced
  // seek's round trip. Cleared on the echo, or once the session leaves stopped.
  let heldClickTick: number | null = null;
  let latestSession: Session | null = null;
  let latestSelfId: string | null = null;

  // Song end (user feedback 2026-11-27: playback doesn't loop). alphaTab
  // finishes and stops on its own, but the session is still 'running', so
  // correctDrift would call play() and start the song over. The host sends
  // the same Stop as the Stop button, and every participant holds still at
  // the end until the session leaves 'running'.
  let finishedWhileRunning = false;
  api.playerFinished.on(() => {
    if (latestSession?.playbackState.status !== 'running') return;
    finishedWhileRunning = true;
    if (latestSession.hostId === latestSelfId) wsClient.send({ type: 'playback-control', action: 'stop' });
  });

  const engineState = state;
  engineState.disposers.push(clientStore.subscribe((s) => {
    latestSession = s.session;
    latestSelfId = s.selfParticipantId;
    if (!s.session || !api.isReadyForPlayback) return;
    if (s.session.playbackState.status !== 'running') finishedWhileRunning = false;

    // alphaTab's native click-to-seek is already active by default
    // (settings.player.enableUserInteraction) — restrict it to the host,
    // and only while paused, rather than building custom seek UI
    // (constitution Principle V).
    const isHost = s.session.hostId === s.selfParticipantId;
    const canSeek = isHost && s.session.playbackState.status !== 'running';
    if (canSeek !== lastAppliedInteraction) {
      api.settings.player.enableUserInteraction = canSeek;
      api.updateSettings();
      lastAppliedInteraction = canSeek;
    }

    // Key the backing-participant free-run off ENGINE TRUTH — the score the
    // live api actually holds (T013's recording path sets score.backingTrack)
    // — not session.playbackSource. This reflects what the engine IS, killing
    // the "a caller forgot the flag / session-vs-engine disagreement during
    // the rebuild window" class (the T019-surfaced wiring gap).
    const isBackingParticipant = api.score?.backingTrack != null;
    // projectionBpm intentionally left unwired: correctDrift reads it only
    // when isBackingParticipant is false AND the host source is a recording —
    // a mixed-source session the server rejects (session-wide source), so that
    // path is unreachable in production. Wiring a value only a dead path reads
    // would be dead weight (Principle II).
    // Spotlight-exempt (T002 finding, plan-f841-2026-07-24-bdce.md):
    // correctDrift's own stopped-state reset (playbackState.status ===
    // 'stopped' — the pre-playback Lobby state Spotlight mode targets) isn't
    // edge-triggered on the Stop transition; it re-checks on every single
    // subscribe callback while stopped. Left unguarded, it stomps the
    // Spotlight-follow assignment below back to 0 on the very next store
    // update after it's applied — confirmed via instrumented diagnostic
    // (applied tick, then immediately reset before ever being read back).
    // A *boolean* exemption, not an exact-tick one: alphaTab's tickPosition
    // setter doesn't round-trip exactly (the async worker settles a set of
    // 200 to 201, same non-exact-equality quantization
    // STOPPED_RESET_TOLERANCE_TICKS already exists for below) — an
    // exact-tick exempt comparison fails against that quantized readback and
    // still resets. Exempting on spotlightMode alone (whenever a tick is
    // actively held) lets a real Stop, unrelated to Spotlight, still reset
    // normally in every other case — including once spotlightMode or
    // lobbyCursorTick clears again.
    const spotlightHoldingTick = s.session.spotlightMode && s.session.lobbyCursorTick !== null;
    const serverState = s.session.playbackState;
    if (
      heldClickTick !== null &&
      (!isHost || serverState.status !== 'stopped' || Math.abs(serverState.tickPosition - heldClickTick) <= PROGRAMMATIC_SEEK_TOLERANCE_TICKS)
    ) {
      heldClickTick = null;
    }
    const parkState = heldClickTick !== null ? { ...serverState, tickPosition: heldClickTick } : serverState;
    if (!finishedWhileRunning) correctDrift(api, parkState, isHost, (tick) => {
      lastProgrammaticTick = tick;
    }, undefined, isBackingParticipant, spotlightHoldingTick);
    applyPlaybackSettings(api, s.session);

    // Start marker (per-song-default-start-point, ui.md): the server holds
    // Session.startMarkerBar as a bar, and the host's client is the only one
    // that can map it to a tick (the server never parses the .gp), so it
    // moves playbackState.tickPosition there through the ordinary seek relay.
    // The broadcast echo then parks every client there (correctDrift's
    // stopped branch), and Start plays from it, in recording mode too: the
    // running branch assigns api.tickPosition and alphaTab maps it through
    // the sync points to the recording's time.
    if (s.session.selectedSong === song.id) {
      const markerBar = s.session.startMarkerBar ?? null;
      const seekTo = seedDefaultStart({
        status: s.session.playbackState.status,
        songId: song.id,
        markerBar,
        serverTick: s.session.playbackState.tickPosition,
        isHost,
        startTick: defaultStartTick(api.score, api.tickCache, markerBar ?? undefined),
      });
      if (seekTo !== null) wsClient.send({ type: 'playback-control', action: 'seek', tickPosition: seekTo });
    }

    // Spotlight mode (ui.md "lobby cursor"): force this participant's view
    // to follow the host's lobbyCursorTick only while the host-only toggle
    // is on. Guarded on the tick actually changing, not just re-applied
    // every store tick, and tracked via lastProgrammaticTick so the seek
    // listener below doesn't mistake this for a real user seek.
    if (s.session.spotlightMode && s.session.lobbyCursorTick !== null && s.session.lobbyCursorTick !== lastAppliedSpotlightTick) {
      lastAppliedSpotlightTick = s.session.lobbyCursorTick;
      api.tickPosition = s.session.lobbyCursorTick;
      lastProgrammaticTick = s.session.lobbyCursorTick;
    }
  }));

  // Broadcasts a host's seek to the rest of the session. Guarded against a
  // feedback loop: correctDrift's own `api.tickPosition = ...` assignment
  // above fires this same event with `isSeek: true` — ignore any seek that
  // matches the tick we just applied ourselves rather than one the host
  // actually clicked. Also guarded on `isReadyForPlayback`: alphaTab fires
  // its own internal `isSeek: true` position-reset while the sequencer is
  // still preparing MIDI (confirmed empirically — `currentTick` lands near
  // the start with `isReadyForPlayback` still false), well before the host
  // could have clicked anything; without this guard that spurious internal
  // event gets broadcast as a real seek. The actual network send is
  // debounced (plan-lobby-cursor-race-2026-07-04.md) so a rapid burst of
  // clicks collapses to one broadcast after the host stops clicking,
  // instead of every intermediate click force-resetting every other
  // participant's view — the guards above still run synchronously per raw
  // event (same-tick-sensitive against lastProgrammaticTick), only the send
  // itself is coalesced.
  const debouncedSendSeek = debounce((tickPosition: number) => {
    wsClient.send({ type: 'playback-control', action: 'seek', tickPosition });
  }, 150);
  //
  // Only a seek that follows a real click on the tab is broadcast
  // (per-song-default-start-point): alphaTab's beatMouseDown fires on the
  // press, and click-to-seek assigns the tick on the release. Without this
  // gate, alphaTab's own late seek event after a Stop's pause() — landing on
  // some earlier position, not the park target — went out as a host seek,
  // moving the session's stopped position (and so where Start plays from,
  // and where the start marker's seek had just put everyone) to a stray tick.
  let clickSeekArmed = false;
  api.beatMouseDown.on(() => {
    clickSeekArmed = true;
  });
  api.playerPositionChanged.on((e) => {
    if (!e.isSeek) return;
    if (!api.isReadyForPlayback) return;
    // Within a few ticks, not exact: alphaTab's worker settles an assigned
    // tickPosition near, not on, the value (set 1920, reads back 1921), so
    // an exact match re-broadcast the host's own stopped-state park
    // (per-song-default-start-point) as a fresh seek. A real click lands on
    // a beat, never this close to the tick just applied.
    if (lastProgrammaticTick !== null && Math.abs(e.currentTick - lastProgrammaticTick) <= PROGRAMMATIC_SEEK_TOLERANCE_TICKS) return;
    if (!latestSession || latestSession.hostId !== latestSelfId) return;
    if (!clickSeekArmed) return;
    clickSeekArmed = false;
    if (latestSession.playbackState.status === 'stopped') heldClickTick = e.currentTick;
    debouncedSendSeek(e.currentTick);
  });

  // Host-only periodic tick-report (infrastructure.md Session & Real-Time
  // Sync): the server can't compute tickPosition itself (it never parses
  // the GP file), so the host's client periodically self-reports its own
  // real, continuously-advancing api.tickPosition while playback is
  // running. Checked fresh each tick against latestSession/latestSelfId
  // (set above, before the isReadyForPlayback gate) — deliberately NOT
  // folded into the clientStore.subscribe block above, since that block
  // early-returns whenever !api.isReadyForPlayback, which never becomes
  // true under browser automation (per this file's CT test's scope note);
  // gating the reporter on it too would make it untestable in CT for the
  // same reason. Also deliberately not gated on isReadyForPlayback for the
  // same reason — in real production the host has already passed the
  // readiness flow by the time status is 'running', so this is a
  // non-issue in practice.
  const tickReporter = setInterval(() => {
    if (!latestSession || latestSession.hostId !== latestSelfId) return;
    if (latestSession.playbackState.status !== 'running') return;
    wsClient.send({ type: 'playback-tick-report', tickPosition: api.tickPosition });
  }, 1000);
  engineState.disposers.push(() => clearInterval(tickReporter));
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
/** Destroys the live engine (stopping any playback) and resets the store's engineReady flag so the loading indicator reappears for the next engine. */
/**
 * The song's lyrics placed on the playback timeline, for the in-tab ticker and
 * both horizontal lyrics bands: GP-semantics dispatch from the published raw
 * line when present (feedback F001; per-beat walkSyllables stays the legacy
 * fallback), regrouped into the song's lines, then unrolled over alphaTab's
 * playback order (`api.tickCache`). The song's per-pass lyric lines
 * (`lyricsPassLines`, feature per-pass-lyrics) are dispatched the same way,
 * each from its own start bar, so a repeated bar's later pass shows its own
 * words — the same `unrollSyllables` call the pipeline's `.lrc` makes.
 */
function placeSongLyrics(
  song: CatalogSong,
  score: at.model.Score,
  tickCache: Parameters<typeof playbackOrderOf>[1],
  lyricsTrackIndex: number,
  lyricsLineIndex: number,
  lyricLineBreaks: number[],
): { placed: PlacedSyllable[]; order: PlaybackOrder } {
  const rawLine = song.lyricsRawLine;
  const syllables = rawLine
    ? walkLyricBeatsFromRawLine(score, lyricsTrackIndex, rawLine, song.lyricsRawLineStartBar ?? 0)
    : walkLyricBeats(score, lyricsTrackIndex, lyricsLineIndex);
  const written = groupIntoLines(syllables, lyricLineBreaks).flat();
  const passLines: PassLyricLine[] = rawLine
    ? (song.lyricsPassLines ?? []).map((pass) => ({
        line: pass.line,
        syllables: walkLyricBeatsFromRawLine(score, lyricsTrackIndex, pass.rawLine, pass.startBar),
      }))
    : [];
  const order = playbackOrderOf(score, tickCache);
  return { placed: unrollSyllables(written, order.masterBarStarts, order.plays, passLines), order };
}

/** Each per-pass lyric line's own display-line breaks, keyed by its GP line index (`groupPlacedIntoLines`). */
function passLineBreaksOf(song: CatalogSong): Map<number, number[]> {
  return new Map((song.lyricsPassLines ?? []).map((pass) => [pass.line, pass.lineBreaks]));
}

function destroyEngine(): void {
  if (!state) return;
  // api.destroy() only tears down alphaTab's own DOM/synth — the lyrics
  // ticker overlay is this module's DOM (createLyricsOverlay) and would
  // otherwise keep scrolling the OLD song's lyrics under the new engine
  // (observed live during the F001 fix verification).
  state.overlay?.destroy();
  state.tabScrollEl?.querySelector('.hview-early-stop')?.remove();
  state.disposeHorizontal?.();
  for (const dispose of state.disposers) dispose();
  state.api.destroy();
  state = undefined;
  barTickMap.set(null);
  clientStore.update((s) => (s.engineReady ? { ...s, engineReady: false } : s));
  beatWidgetState.set(IDLE_BEAT_STATE);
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

/** Show or hide the in-tab lyrics ticker (Settings › Lyrics, Show lyrics). */
export function setEngineLyricsVisible(visible: boolean): void {
  if (!state) return;
  state.showOverlay = visible;
  state.overlay?.setVisible(state.showOverlay);
  // Mirrors into clientStore (tasks-bottom-bar-icons-47a6.md T004) so
  // App.svelte can reactively collapse the strip's reserved
  // `padding-bottom` — this module-closure flag isn't otherwise visible
  // outside playback-engine.ts.
  clientStore.update((s) => ({ ...s, lyricsOverlayVisible: state!.showOverlay }));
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

export function setEngineTheme(theme: Theme): void {
  if (!state) return;
  state.theme = theme;
  if (!state.isLyricsPart) setTheme(state.api, state.theme);
}

/** Applies the personal audible-metronome preference to the live engine (visible or headless alike); no-op when no engine is active — same contract as setEngineTheme. */
export function setEngineMetronome(enabled: boolean): void {
  if (!state) return;
  state.api.metronomeVolume = enabled ? 1 : 0;
}

/**
 * Applies a personal "mute this part" preference (ui.md Preferences tab,
 * track-mute-preference.ts) to the live engine's currently loaded score via
 * alphaTab's own api.changeTrackMute() — every participant's instance
 * already plays the full multi-track mix regardless of which part they're
 * rendering, so this only silences a track locally, never touching what's
 * loaded or session state. No-op (not a throw) both when no engine exists
 * yet and when the score hasn't loaded — changeTrackMute needs real Track
 * objects that only exist once scoreLoaded has fired and populated
 * state.score (mirrors setEngineMetronome's `if (!state) return;` shape,
 * with an added guard for state.score).
 */
/** Applies the personal lyrics-ticker font-size preference to the live overlay (if one exists); no-op otherwise — same contract as setEngineMetronome. */
export function setEngineLyricsTickerFontSize(size: LyricsTickerFontSize): void {
  state?.overlay?.setFontSize(size);
}

/** Applies the personal "Lyrics ticker position" preference to the live overlay (if one exists); no-op otherwise — same contract as setEngineMetronome. */
export function setEngineLyricsTickerPosition(position: LyricsTickerPosition): void {
  state?.overlay?.setPosition(position);
}

/** Applies the personal lyrics ticker anchor (lyrics-ticker-scroll-modes) to the live overlay (if one exists); no-op otherwise — same contract as setEngineMetronome. */
export function setEngineLyricsTickerAnchor(anchor: LyricsTickerAnchor): void {
  state?.overlay?.setAnchor(anchor);
}

/** Applies the personal lyrics ticker scroll style (lyrics-ticker-scroll-modes) to the live overlay (if one exists); no-op otherwise. */
export function setEngineLyricsTickerScroll(scroll: LyricsTickerScroll): void {
  state?.overlay?.setScroll(scroll);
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

/** Applies the personal "Measure markers" preference (bar line, bar number) to the live overlay (if one exists); no-op otherwise — same contract as setEngineMetronome. */
export function setEngineMeasureMarkers(markers: MeasureMarkers): void {
  state?.overlay?.setMeasureMarkers(markers);
}

export function setEngineTrackMute(trackIndex: number, muted: boolean): void {
  if (!state) return;
  if (!state.score) return;
  const track = state.score.tracks[trackIndex];
  if (!track) return;
  state.api.changeTrackMute([track], muted);
}
