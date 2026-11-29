import { tick } from 'svelte';
import { derived } from 'svelte/store';
import { clientStore, isRunning, selectedSong, selfParticipant } from '../session/store';
import { barsPerRow, effectiveBarsPerRow, horizontalView } from '../preferences/preferences';
import { dropEngineIfSongChanged, ensurePlaybackEngine, renderNowVisible, setEngineBarsPerRow, setEngineEarlyStop } from './playback-engine';
import type { EngineContainers } from './playback-engine';

/** The elements App.svelte renders for the engine. */
export interface EngineElements extends EngineContainers {
  /** The tab area's outer box, scrolled into view when the horizontal view starts. */
  engineContainersEl: HTMLElement;
}

/** What the binding drives; injectable so a unit test can watch it. */
export interface EngineBindingDeps {
  ensurePlaybackEngine: typeof ensurePlaybackEngine;
  dropEngineIfSongChanged: typeof dropEngineIfSongChanged;
  setEngineBarsPerRow: typeof setEngineBarsPerRow;
  setEngineEarlyStop: typeof setEngineEarlyStop;
  renderNowVisible: typeof renderNowVisible;
  /** Runs `fn` once Svelte has patched the DOM and the browser has laid it out. */
  afterRender: (fn: () => void) => void;
  /** Best-effort landscape lock (most browsers allow it only in fullscreen). */
  lockLandscape: () => void;
}

const defaultDeps: EngineBindingDeps = {
  ensurePlaybackEngine,
  dropEngineIfSongChanged,
  setEngineBarsPerRow,
  setEngineEarlyStop,
  renderNowVisible,
  afterRender: (fn) => void tick().then(() => requestAnimationFrame(fn)),
  lockLandscape: () => {
    const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    orientation?.lock?.('landscape').catch(() => {});
  },
};

/**
 * Keeps this participant's playback engine in step with the session and
 * their own preferences (moved out of App.svelte, constitution Principle
 * III). Returns the one `dispose()` for everything it subscribes to
 * (Principle X).
 *
 * On every change of its inputs it:
 * - drops an engine still holding a different song the moment the host's
 *   selectedSong lands (feedback F001's stale-score guard: the server
 *   clears selectedPart on a song change, so the build below wouldn't run
 *   until a part is re-picked, and Start would play the old score);
 * - applies bars per row (ui.md Settings › View: the host's choice while
 *   everyone follows the host, otherwise this participant's own) to an
 *   existing engine, and bakes it into a new one;
 * - builds (or keeps) the engine as soon as a part is known, in the Lobby,
 *   so per-participant loading and readiness resolve before Start (ui.md);
 *   the horizontal view (a personal preference) is fixed per engine, so
 *   flipping it rebuilds;
 * - passes the host's early-stop point on (the horizontal view draws it in
 *   the sheet; the paged view's scrim is App.svelte's).
 *
 * And on a transition:
 * - the first time a part shows, one explicit render: alphaTab skips its
 *   first render if the container is display:none at that instant, so
 *   this is a safety net, deferred past Svelte's DOM patch and a frame so
 *   it can't race the `visible` class;
 * - when the horizontal view starts playing, the tab band is brought fully
 *   into view (the vertical counterpart of the paged view's cursor follow);
 * - when the horizontal view reaches Playback, a landscape lock is tried
 *   (the "rotate" prompt is the real mechanism).
 */
export function bindPlaybackEngine(els: EngineElements, deps: EngineBindingDeps = defaultDeps): () => void {
  const inputs = derived([clientStore, selfParticipant, selectedSong, barsPerRow, horizontalView, isRunning], ([s, participant, song, ownBarsPerRow, horizontal, running]) => ({
    s,
    participant,
    song,
    ownBarsPerRow,
    horizontal,
    running,
  }));

  let hadPart = false;
  let scrolledForRun = false;
  let lockedForPlayback = false;

  return inputs.subscribe(({ s, participant, song, ownBarsPerRow, horizontal, running }) => {
    const session = s.session;
    const hasPart = participant?.selectedPart != null;
    const isLyricsPart = participant?.selectedPart === 'lyrics';

    if (session?.selectedSong) deps.dropEngineIfSongChanged(session.selectedSong);

    const layoutBarsPerRow = effectiveBarsPerRow(session?.hostBarsPerRow ?? null, ownBarsPerRow);
    deps.setEngineBarsPerRow(layoutBarsPerRow);

    if (session && s.wsClient && hasPart && song) {
      const part = session.availableParts.find((p) => p.trackIndex === participant!.selectedPart);
      const trackIndex = isLyricsPart ? (song.lyricsTrackIndex ?? 0) : (part?.trackIndex ?? 0);
      const { tabContainer, overlayContainer, fullLyricsEl, tabScrollEl } = els;
      deps.ensurePlaybackEngine(
        { tabContainer, overlayContainer, fullLyricsEl, tabScrollEl },
        s.wsClient,
        song,
        trackIndex,
        isLyricsPart,
        session.playbackSource,
        layoutBarsPerRow,
        horizontal,
      );
    }

    if (hasPart && !hadPart) deps.afterRender(() => deps.renderNowVisible());
    hadPart = hasPart;

    const horizontalActive = horizontal && hasPart;
    const scrollForRun = horizontalActive && running && !isLyricsPart;
    if (scrollForRun && !scrolledForRun) void tick().then(() => els.engineContainersEl.scrollIntoView({ block: 'start' }));
    scrolledForRun = scrollForRun;

    const lockForPlayback = horizontalActive && s.view === 'playback';
    if (lockForPlayback && !lockedForPlayback) deps.lockLandscape();
    lockedForPlayback = lockForPlayback;

    deps.setEngineEarlyStop(session?.earlyStopTick ?? null);
  });
}
