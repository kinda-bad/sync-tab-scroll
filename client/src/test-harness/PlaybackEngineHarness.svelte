<script lang="ts">
  import { onMount } from 'svelte';
  import { ensurePlaybackEngine, renderNowVisible, seekAsHost, setEngineEarlyStop, setEngineBarsPerRow, __getEngineStateForTesting } from '../playback/playback-engine';
  import { lyricsTickerScroll, trackMute } from '../preferences/preferences';
  import { clientStore } from '../session/store';
  import { playbackPosition } from '../playback/playback-position';
  import { barTickMap } from '../playback/bar-tick';
  import { hostTabSeeks } from '../playback/host-tab-seek';
  import { cancelMeasurePick, measurePick, startMeasurePick, type MeasurePickTarget } from '../playback/measure-pick';
  import { get } from 'svelte/store';
  import type { CatalogPart, CatalogSong, Session } from '@sync-tab-scroll/shared';
  import type { WsClient } from '../session/ws-client';

  export let gpFilePath: string;
  export let trackIndex: number;
  export let startHidden = false;
  // T001 (tasks-lyrics-only-view-fix-2-c7cf.md): lets a CT test exercise
  // the headless lyrics-part path through the real ensurePlaybackEngine
  // wiring (lrc fetch + playerPositionChanged line-matching), instead of
  // reimplementing that logic in the harness itself.
  export let isLyricsPart = false;
  export let lyricsLrc: string | null = null;
  // T015: lets a CT test drive a session audio-source switch (synth ->
  // recording) through the real ensurePlaybackEngine rebuild path. The
  // recording-capable song variant carries these when switching to recording.
  export let recordingPath: string | null = null;
  export let syncPoints: import('@sync-tab-scroll/shared').FlatSyncPoint[] | null = null;
  // Lets a CT test vary the song's lyric metadata (e.g. an lrclib-sourced
  // song: lyricsTrackIndex null + its own syncPoints) without a new harness.
  export let songOverrides: Partial<CatalogSong> = {};
  // Horizontal view (feature horizontal-scroll-view): builds the engine in
  // the one-line layout inside the same band structure App.svelte uses.
  export let horizontal = false;
  export let barsPerRow: number | null = null;
  // Lets a CT test put the harness's song in a session whose parts differ
  // from the song's own (the engine reads the default mute from the
  // session's parts when the session has this song selected).
  export let sessionParts: CatalogPart[] | null = null;

  let tabContainer: HTMLDivElement;
  let overlayContainer: HTMLDivElement;
  let fullLyricsEl: HTMLDivElement;
  let tabScrollEl: HTMLDivElement;

  onMount(() => {
    const sent: unknown[] = [];
    const wsClient: WsClient = { send: (m) => sent.push(m), close: () => {} };
    (window as unknown as { __sentMessages: unknown[]; __wsClient: WsClient; __getApi: () => unknown }).__sentMessages = sent;
    (window as unknown as { __wsClient: WsClient }).__wsClient = wsClient;
    (window as unknown as { __getApi: () => unknown }).__getApi = () => __getEngineStateForTesting()?.api;
    (window as unknown as { __getEngineState: () => unknown }).__getEngineState = () => __getEngineStateForTesting();
    // Test-only: exposes the real clientStore so a CT test can drive
    // isHost/playbackState.status without a real WS server — the reporter
    // timer under test (session-sync-binding.ts) reads this store directly.
    (window as unknown as { __clientStore: typeof clientStore }).__clientStore = clientStore;
    (window as unknown as { __playbackPosition: typeof playbackPosition }).__playbackPosition = playbackPosition;
    // Test-only hook for T007's render-race repro (tasks-session-lifecycle-836f.md):
    // lets the test call the exact production function at a controlled instant,
    // and separately lets the test flip visibility independent of any Svelte
    // reactive block (App.svelte's own tick()+rAF safety net isn't present here).
    (window as unknown as { __renderNowVisible: () => void }).__renderNowVisible = renderNowVisible;
    (window as unknown as { __setEarlyStop: (tick: number | null) => void }).__setEarlyStop = setEngineEarlyStop;
    // progress-strip-times-and-seek: the host-seek entry point the position strip and arrow keys use.
    (window as unknown as { __seekAsHost: (tick: number) => boolean }).__seekAsHost = seekAsHost;
    // How many tab clicks the binding has counted as host seeks (host-tab-seek.ts).
    (window as unknown as { __hostTabSeeks: () => number }).__hostTabSeeks = () => get(hostTabSeeks);
    (window as unknown as { __setBarsPerRow: (n: number | null) => void }).__setBarsPerRow = setEngineBarsPerRow;
    (window as unknown as { __setLyricsScroll: (scroll: string) => void }).__setLyricsScroll = (scroll) => lyricsTickerScroll.set(scroll as never);
    // settings-menu-reorganization: the loaded song's bars, published for the
    // Settings modal's bar inputs.
    (window as unknown as { __getBarTickMap: () => unknown }).__getBarTickMap = () => get(barTickMap);
    // pick-measure-from-tab: starts a pick through the real controller and
    // records how it ended (`undefined` while active, then a bar or null).
    const pickWin = window as unknown as {
      __startMeasurePick: (target: MeasurePickTarget) => void;
      __cancelMeasurePick: () => void;
      __measurePick: () => unknown;
      __pickResult: number | null | undefined;
    };
    pickWin.__startMeasurePick = (target) => {
      pickWin.__pickResult = undefined;
      void startMeasurePick(target).then((bar) => {
        pickWin.__pickResult = bar;
      });
    };
    pickWin.__cancelMeasurePick = cancelMeasurePick;
    pickWin.__measurePick = () => get(measurePick);
    // Test-only hook for T002 (tasks-part-mute-toggle-f0d4.md): sets the
    // real "mute this part" preference for the harness's song, which the
    // engine follows.
    (window as unknown as { __setTrackMute: (trackIndex: number, muted: boolean) => void }).__setTrackMute = (trackIndex, muted) =>
      trackMute('creep', trackIndex, []).set(muted);

    const song: CatalogSong = {
      id: 'creep',
      catalogueId: 'default',
      name: 'Creep',
      artist: 'Radiohead',
      gpFilePath,
      parts: [
        { instrumentName: 'Guitar', trackIndex: 0 },
        { instrumentName: 'Bass', trackIndex: 1 },
      ],
      lyricsLrc,
      lyricsTrackIndex: 0,
      lyricsLineIndex: 0,
      lyricLineBreaks: [6, 7, 6],
      recordingPath: null,
      syncPoints: null,
      ...songOverrides,
    };

    if (sessionParts) {
      const session: Session = {
        code: 'ABCD',
        selectedSong: song.id,
        availableParts: sessionParts,
        participants: [],
        hostId: 'host-1',
        playbackState: { status: 'paused', tickPosition: 0, bpm: 120, serverTimestamp: Date.now() },
        countInEnabled: false,
        lobbyCursorTick: null,
        spotlightMode: false,
        playbackSource: 'synth',
        pendingHostRequest: null,
        unlockedCatalogueIds: [],
        hostBarsPerRow: null,
        earlyStopTick: null,
        startMarkerBar: null,
      };
      clientStore.update((s) => ({ ...s, session }));
    }

    ensurePlaybackEngine({ tabContainer, overlayContainer, fullLyricsEl, tabScrollEl }, wsClient, song, trackIndex, isLyricsPart, 'synth', barsPerRow, horizontal);

    // Test-only: spies on the real api.changeTrackMute (alphaTab's own
    // method — it only mutates internal synth channel state, not readable
    // back off the Track model) by wrapping it right after engine creation,
    // before scoreLoaded can fire, so both a live preference change and T003's automatic apply-persisted-mutes-at-scoreLoaded loop
    // are observable in tests.
    const engineApi = __getEngineStateForTesting()?.api;
    if (engineApi) {
      const calls: unknown[] = [];
      (window as unknown as { __changeTrackMuteCalls: unknown[] }).__changeTrackMuteCalls = calls;
      const original = engineApi.changeTrackMute.bind(engineApi);
      engineApi.changeTrackMute = (tracks, mute) => {
        calls.push({ trackIndexes: tracks.map((t) => t.index), mute });
        original(tracks, mute);
      };
    }

    // Test-only: mirrors App.svelte's reactive re-invocation of
    // ensurePlaybackEngine when a participant's selectedPart changes —
    // lets a CT test simulate a part switch without a real session/store.
    (window as unknown as { __switchPart: (newTrackIndex: number) => void }).__switchPart = (newTrackIndex: number) => {
      ensurePlaybackEngine({ tabContainer, overlayContainer, fullLyricsEl }, wsClient, song, newTrackIndex, isLyricsPart);
    };

    // Test-only: mirrors App.svelte's reactive re-invocation of
    // ensurePlaybackEngine when the HOST changes the session's selectedSong
    // (T002, tasks-widgets-gp5-songswitch-a046.md) — a different CatalogSong
    // (new id + gpFilePath), same part kind/track index. Without a song-
    // identity check in EngineState this used to early-return and leave the
    // old score loaded (feedback F001).
    (window as unknown as { __switchSong: (newSongId: string, newGpFilePath: string, newTrackIndex: number) => void }).__switchSong = (
      newSongId: string,
      newGpFilePath: string,
      newTrackIndex: number,
    ) => {
      const newSong: CatalogSong = { ...song, id: newSongId, name: newSongId, gpFilePath: newGpFilePath };
      ensurePlaybackEngine({ tabContainer, overlayContainer, fullLyricsEl }, wsClient, newSong, newTrackIndex, isLyricsPart);
    };

    // Test-only (T015): mirrors App.svelte re-invoking ensurePlaybackEngine
    // when the session's playbackSource changes. Switching to recording feeds
    // the recording-capable variant (recordingPath + syncPoints) so the rebuilt
    // engine can attach the backing track.
    (window as unknown as { __switchSource: (source: 'synth' | 'recording') => void }).__switchSource = (source) => {
      const nextSong: CatalogSong = source === 'recording' ? { ...song, recordingPath, syncPoints } : song;
      ensurePlaybackEngine({ tabContainer, overlayContainer, fullLyricsEl, tabScrollEl }, wsClient, nextSong, trackIndex, isLyricsPart, source, barsPerRow, horizontal);
    };

    // Test-only: mirrors App.svelte re-invoking ensurePlaybackEngine when the
    // personal horizontal-view preference flips (a rebuild in the other layout).
    (window as unknown as { __switchHorizontal: (on: boolean) => void }).__switchHorizontal = (on) => {
      horizontal = on;
      ensurePlaybackEngine({ tabContainer, overlayContainer, fullLyricsEl, tabScrollEl }, wsClient, song, trackIndex, isLyricsPart, 'synth', barsPerRow, on);
    };
  });
</script>

<!-- Same order and structure as App.svelte: the overlay container comes
     first so a top ticker's reserved space (or the horizontal view's lyrics
     band) sits above the tab. -->
<div class="engine-containers visible" class:horizontal data-testid="engine-containers">
  <div bind:this={overlayContainer} data-testid="overlay-container" class="lyrics-overlay-container"></div>
  <div class="tab-band">
    <div bind:this={tabScrollEl} class="tab-scroll" data-testid="tab-scroll">
      <div bind:this={tabContainer} data-testid="tab-container" class="tab-container" style={startHidden ? 'display: none' : ''}></div>
    </div>
  </div>
  {#if horizontal && !isLyricsPart}<div class="hview-playhead" data-testid="playhead"></div>{/if}
</div>
<div bind:this={fullLyricsEl} data-testid="full-lyrics" class="full-lyrics-view" class:visible={isLyricsPart} class:horizontal={horizontal && isLyricsPart}></div>
