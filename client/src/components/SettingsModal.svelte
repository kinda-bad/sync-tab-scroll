<script lang="ts">
  import { clientStore } from '../store';
  import Modal from './Modal.svelte';
  import Button from './Button.svelte';
  import ReadinessBadge from './ReadinessBadge.svelte';
  import ListRow from './ListRow.svelte';
  import TrackRow from './TrackRow.svelte';
  import HorizontalViewSetting from './HorizontalViewSetting.svelte';
  import { applyTheme, loadStoredTheme, persistTheme, type StoredTheme } from '../theme';
  import { debounce } from '../debounce';
  import { loadStoredMetronome, persistMetronome } from '../metronome-preference';
  import { loadStoredBarsPerRow, persistBarsPerRow } from '../bars-per-row-preference';
  import { loadStoredTrackMute, persistTrackMute } from '../track-mute-preference';
  import {
    setEngineMetronome,
    setEngineTrackMute,
    setEngineLyricsTickerFontSize,
    setEngineLyricsTickerPosition,
    setEngineMeasureMarkersVisible,
    setEngineLyricsTickerAnchor,
    setEngineLyricsTickerScroll,
  } from '../playback-engine';
  import {
    loadStoredLyricsTickerAnchor,
    loadStoredLyricsTickerScroll,
    persistLyricsTickerAnchor,
    persistLyricsTickerScroll,
    type LyricsTickerAnchor,
    type LyricsTickerScroll,
  } from '../lyrics-ticker-motion-preference';
  import {
    loadStoredLyricsTickerPosition,
    persistLyricsTickerPosition,
    type LyricsTickerPosition,
  } from '../lyrics-ticker-position-preference';
  import {
    loadStoredLyricsTickerFontSize,
    persistLyricsTickerFontSize,
    type LyricsTickerFontSize,
  } from '../lyrics-ticker-font-size-preference';
  import { loadStoredMeasureMarkers, persistMeasureMarkers } from '../lyrics-measure-markers-preference';
  import { partDisplayNames, formatPartDisplayName } from '../part-display-name';
  import { isRecordingCapable } from '@sync-tab-scroll/shared';
  import { barTickMap, barAtTick, barCount, barEndTick, barStartTick } from '../bar-tick';

  export let open: boolean;
  export let onClose: (() => void) | undefined = undefined;

  // Five tabs by what the user is trying to do (ui.md Settings,
  // settings-menu-reorganization): People (who's here + host transfer),
  // Playback (where a run-through starts, stops and points), View (how the
  // tab looks), Lyrics (the in-tab lyrics ticker) and Audio (what you hear).
  // Who can change a control is shown on the control itself (a "Host"
  // badge), not by which tab it's in.
  type SettingsTab = 'people' | 'playback' | 'view' | 'lyrics' | 'audio';
  const TABS: { id: SettingsTab; label: string }[] = [
    { id: 'people', label: 'People' },
    { id: 'playback', label: 'Playback' },
    { id: 'view', label: 'View' },
    { id: 'lyrics', label: 'Lyrics' },
    { id: 'audio', label: 'Audio' },
  ];
  let activeTab: SettingsTab = 'people';
  let lobbyCursorInput = 1;
  let theme: StoredTheme = loadStoredTheme() ?? 'dark';
  const THEME_FAMILIES = ['riot', 'cyberpunk', 'mono'] as const;
  type ThemeFamily = (typeof THEME_FAMILIES)[number];
  const THEME_FAMILY_LABELS: Record<ThemeFamily, string> = { riot: 'Riot', cyberpunk: 'Cyberpunk', mono: 'Mono' };

  // Two orthogonal controls (ui.md Preferences, brand.md Themes) combine
  // into the one flat `StoredTheme`/`data-theme` value `theme.ts` actually
  // persists and `applyTheme()` consumes — derived from it on mount/every
  // change, never a second source of truth (constitution Principle I).
  $: themeFamily = (theme.startsWith('cyberpunk') ? 'cyberpunk' : theme.startsWith('mono') ? 'mono' : 'riot') as ThemeFamily;
  $: themeMode = (theme.endsWith('dark') ? 'dark' : 'light') as 'dark' | 'light';

  let metronome = loadStoredMetronome();
  let barsPerRow: number | null = loadStoredBarsPerRow();
  function setBarsPerRow(n: number | null) {
    barsPerRow = n;
    persistBarsPerRow(n);
  }
  let lyricsTickerFontSize: LyricsTickerFontSize = loadStoredLyricsTickerFontSize();
  let measureMarkers = loadStoredMeasureMarkers();
  let lyricsTickerPosition: LyricsTickerPosition = loadStoredLyricsTickerPosition();
  const LYRICS_TICKER_FONT_SIZES: LyricsTickerFontSize[] = ['small', 'medium', 'large', 'huge'];
  const LYRICS_TICKER_POSITIONS: LyricsTickerPosition[] = ['top', 'bottom'];

  // How the ticker moves (lyrics-ticker-scroll-modes): personal, this
  // device only, same persist + apply-live shape as the position above.
  let lyricsTickerAnchor: LyricsTickerAnchor = loadStoredLyricsTickerAnchor();
  let lyricsTickerScroll: LyricsTickerScroll = loadStoredLyricsTickerScroll();
  const LYRICS_TICKER_ANCHORS: { value: LyricsTickerAnchor; label: string }[] = [
    { value: 'center', label: 'Center' },
    { value: 'left', label: 'Left' },
  ];
  const LYRICS_TICKER_SCROLLS: { value: LyricsTickerScroll; label: string }[] = [
    { value: 'glide', label: 'Smooth' },
    { value: 'constant', label: 'Every syllable' },
    { value: 'edge', label: 'At the edges' },
    { value: 'line', label: 'One line at a time' },
  ];
  function setLyricsTickerAnchor(anchor: LyricsTickerAnchor) {
    lyricsTickerAnchor = anchor;
    persistLyricsTickerAnchor(anchor);
    setEngineLyricsTickerAnchor(anchor);
  }
  function setLyricsTickerScroll(scroll: LyricsTickerScroll) {
    lyricsTickerScroll = scroll;
    persistLyricsTickerScroll(scroll);
    setEngineLyricsTickerScroll(scroll);
  }

  // Personal, this-device-only "mute parts" preference (ui.md Preferences
  // tab, track-mute-preference.ts) — keyed per song+track, so recomputed
  // whenever the loaded session (and thus its selectedSong/availableParts)
  // changes, not on every unrelated clientStore tick (session's own
  // reference only changes on a real session update, same as the rest of
  // this component's session-derived state).
  let trackMutes: Record<number, boolean> = {};
  $: if (session?.selectedSong) {
    const songId = session.selectedSong;
    trackMutes = Object.fromEntries(session.availableParts.map((p) => [p.trackIndex, loadStoredTrackMute(songId, p.trackIndex)]));
  }

  $: session = $clientStore.session;
  $: wsClient = $clientStore.wsClient;
  $: isHost = session?.hostId === $clientStore.selfParticipantId;

  // T017: the "Audio source" control is offered only for a recording-capable
  // selected song (non-null recordingPath AND syncPoints — isRecordingCapable,
  // datamodel.md), and is disabled while playback is running, mirroring the
  // server's own playback-source-set rejection so the UI never offers an action
  // the server will refuse.
  $: selectedSongData = $clientStore.catalog.find((s) => s.id === session?.selectedSong) ?? null;
  $: recordingCapable = isRecordingCapable(selectedSongData);
  $: playbackRunning = session?.playbackState.status === 'running';

  // T018: in recording mode alphaTab plays a single mixed backing track and
  // cannot mix synth audio with it (upstream #1961), so per-part mute/solo and
  // the personal synth metronome have no effect — those controls are disabled
  // with an explanatory reason rather than left silently inert (ui.md).
  $: recordingMode = session?.playbackSource === 'recording';
  const RECORDING_DISABLED_REASON = 'Unavailable while playing the real recording — it is a single mixed track.';

  // Instrument-prominent part labels (ui.md part-name display rule) —
  // derived for the whole part list at once, since uniqueness/numbering is
  // a per-song property. Index-aligned with session.availableParts; shared
  // by the Participants sublabels and the Tracks rows.
  $: partNames = partDisplayNames((session?.availableParts ?? []).map((p) => p.instrumentName));

  function setTheme(family: ThemeFamily, mode: 'dark' | 'light'): void {
    theme = family === 'riot' ? mode : (`${family}-${mode}` as StoredTheme);
    applyTheme(theme);
    persistTheme(theme);
  }

  function toggleThemeFamily() {
    // A cycle (Riot → Cyberpunk → Mono → Riot): one button, like before.
    setTheme(THEME_FAMILIES[(THEME_FAMILIES.indexOf(themeFamily) + 1) % THEME_FAMILIES.length], themeMode);
  }

  function toggleThemeMode() {
    setTheme(themeFamily, themeMode === 'dark' ? 'light' : 'dark');
  }

  // Debounced (plan-lobby-cursor-race-2026-07-04.md) so rapidly changing the
  // input and clicking "Set" repeatedly collapses to one broadcast — created
  // once per component instance, not per call, so repeated calls actually
  // coalesce against the same timer. `clearLobbyCursor` stays undebounced:
  // it's a single deliberate action, not a rapid-input path.
  const debouncedSetLobbyCursor = debounce((tickPosition: number) => {
    wsClient?.send({ type: 'lobby-cursor-set', tickPosition });
  }, 150);

  // The Lobby cursor and Early stop point take bars, like the Start marker;
  // the wire stays in ticks (bar-tick.ts, converted against the song this
  // device has loaded). Null until a song is loaded here.
  $: bars = $barTickMap;
  $: lastBar = bars ? barCount(bars) : 0;
  $: lobbyCursorBar = bars && session?.lobbyCursorTick != null ? barAtTick(bars, session.lobbyCursorTick) : null;
  // The early stop tick is the END of its bar ("stop after bar N"), so the
  // bar it names is the one playing just before it.
  $: earlyStopBar = bars && session?.earlyStopTick != null ? barAtTick(bars, session.earlyStopTick - 1) : null;

  function setLobbyCursor() {
    const tick = bars ? barStartTick(bars, lobbyCursorInput) : null;
    if (tick !== null) debouncedSetLobbyCursor(tick);
  }

  function clearLobbyCursor() {
    wsClient?.send({ type: 'lobby-cursor-set', tickPosition: null });
  }

  function toggleSpotlightMode() {
    wsClient?.send({ type: 'spotlight-mode-set', enabled: !session?.spotlightMode });
  }

  // Host-mandated bars-per-row layout (host-mandated-bars-per-row-layout):
  // same host-only WS-set pattern as spotlightMode/countInEnabled above.
  const BARS_PER_ROW_OPTIONS = [3, 4, 5, 6];
  function setHostBarsPerRow(barsPerRow: number | null) {
    wsClient?.send({ type: 'bars-per-row-set', barsPerRow });
  }

  // Host early-stop point (host-set-early-stop-point-for): same host-only
  // WS-set pattern, mirroring lobby cursor's debounced-input/set/clear shape.
  let earlyStopInput = 1;
  function setEarlyStop() {
    const tick = bars ? barEndTick(bars, earlyStopInput) : null;
    if (tick !== null) wsClient?.send({ type: 'early-stop-set', tickPosition: tick });
  }
  function clearEarlyStop() {
    wsClient?.send({ type: 'early-stop-set', tickPosition: null });
  }

  // Start marker (per-song-default-start-point): the bar every Stop returns
  // to while it's set. Same host-only WS set/clear shape as the early-stop
  // point above; the server validates the bar (a whole number, 1 or more).
  let startMarkerInput = 1;
  function setStartMarker() {
    wsClient?.send({ type: 'start-marker-set', bar: startMarkerInput });
  }
  function clearStartMarker() {
    wsClient?.send({ type: 'start-marker-set', bar: null });
  }

  // Each bar input shows its session value, and 1 when that's cleared (user,
  // 2026-11-28). Only on a change of the session value, so typing isn't
  // overwritten by an unrelated session update.
  let shownStartMarker: number | null | undefined;
  let shownLobbyCursorBar: number | null | undefined;
  let shownEarlyStopBar: number | null | undefined;
  $: {
    const value = session?.startMarkerBar ?? null;
    if (value !== shownStartMarker) {
      shownStartMarker = value;
      startMarkerInput = value ?? 1;
    }
  }
  $: if (lobbyCursorBar !== shownLobbyCursorBar) {
    shownLobbyCursorBar = lobbyCursorBar;
    lobbyCursorInput = lobbyCursorBar ?? 1;
  }
  $: if (earlyStopBar !== shownEarlyStopBar) {
    shownEarlyStopBar = earlyStopBar;
    earlyStopInput = earlyStopBar ?? 1;
  }

  // Personal, this-device-only (ui.md Settings): persists like the
  // theme choice and applies to the live engine immediately; never a WS send.
  // feedback-recording-mode-metronome-lock-reconsidered-c415 F001: no longer
  // force-disabled in recording mode — the toggle still drives the beat
  // widget's visual component (metronomeStore, App.svelte's BeatWidget) even
  // though alphaTab can't layer an audible synth click over a playing
  // backing track (upstream #1961) — setEngineMetronome below is a harmless
  // no-op in that mode (no synth is loaded for a backing-track player).
  function toggleMetronome() {
    metronome = !metronome;
    persistMetronome(metronome);
    setEngineMetronome(metronome);
  }

  // Personal, this-device-only (ui.md Settings): mirrors
  // toggleMetronome's two-call shape exactly, but keyed per (songId,
  // trackIndex) — a mute choice for one song's track must not carry over
  // to a different song's differently-indexed track.
  // Personal, this-device-only (ui.md Settings): mirrors
  // toggleMetronome's two-call shape, but with a 4-way value instead of a
  // boolean.
  function setLyricsTickerFontSize(size: LyricsTickerFontSize) {
    lyricsTickerFontSize = size;
    persistLyricsTickerFontSize(size);
    setEngineLyricsTickerFontSize(size);
  }

  // Personal, this-device-only (ui.md Settings, T005 feature
  // lyrics-ticker-position-preference): mirrors setLyricsTickerFontSize's
  // shape — a 2-way value instead of 4-way.
  function setLyricsTickerPosition(position: LyricsTickerPosition) {
    lyricsTickerPosition = position;
    persistLyricsTickerPosition(position);
    setEngineLyricsTickerPosition(position);
  }

  // Personal, this-device-only (ui.md Settings): mirrors
  // toggleMetronome's two-call shape exactly.
  function toggleMeasureMarkers() {
    measureMarkers = !measureMarkers;
    persistMeasureMarkers(measureMarkers);
    setEngineMeasureMarkersVisible(measureMarkers);
  }

  function toggleTrackMute(trackIndex: number) {
    if (recordingMode) return; // T018: per-part mute has no effect on a mixed backing track
    if (!session?.selectedSong) return;
    const songId = session.selectedSong;
    const muted = !trackMutes[trackIndex];
    trackMutes = { ...trackMutes, [trackIndex]: muted };
    persistTrackMute(songId, trackIndex, muted);
    setEngineTrackMute(trackIndex, muted);
  }

  // "Solo" (T005, ui.md Tracks tab): no new persisted concept — an ordinary
  // batch mute-state change reusing the exact same per-song+track
  // track-mute-preference.ts mechanism as toggleTrackMute, applied to every
  // other part at once (muted) while the soloed part is left unmuted.
  function soloTrack(soloTrackIndex: number) {
    if (recordingMode) return; // T018
    if (!session?.selectedSong) return;
    const songId = session.selectedSong;
    const next: Record<number, boolean> = {};
    for (const part of session.availableParts) {
      const muted = part.trackIndex !== soloTrackIndex;
      next[part.trackIndex] = muted;
      persistTrackMute(songId, part.trackIndex, muted);
      setEngineTrackMute(part.trackIndex, muted);
    }
    trackMutes = { ...trackMutes, ...next };
  }

  // "Mute all" (feature mute-all-parts-button, ui.md Tracks tab): one
  // batch changeTrackMute application over every part — the exact
  // mechanism soloTrack uses — never a new mute state. Simple toggle
  // (plan OQ2 default): when everything is already muted it unmutes all.
  // Count-in/metronome are countInVolume/metronomeVolume, not track
  // channels, so they are structurally untouched here.
  $: allMuted = (session?.availableParts ?? []).length > 0 && (session?.availableParts ?? []).every((p) => trackMutes[p.trackIndex]);

  function toggleMuteAll() {
    if (recordingMode) return; // T018
    if (!session?.selectedSong) return;
    const songId = session.selectedSong;
    const muted = !allMuted;
    const next: Record<number, boolean> = {};
    for (const part of session.availableParts) {
      next[part.trackIndex] = muted;
      persistTrackMute(songId, part.trackIndex, muted);
      setEngineTrackMute(part.trackIndex, muted);
    }
    trackMutes = { ...trackMutes, ...next };
  }

  function toggleCountIn() {
    wsClient?.send({ type: 'count-in-set', enabled: !session?.countInEnabled });
  }

  // T017: host-only session-wide audio-source switch (datamodel.md
  // Session.playbackSource). Guarded against sending while playback runs — the
  // control is also disabled in that state, but the guard keeps the send honest.
  function setPlaybackSource(source: 'synth' | 'recording') {
    if (playbackRunning) return;
    wsClient?.send({ type: 'playback-source-set', source });
  }

  function delegateHost(targetParticipantId: string) {
    wsClient?.send({ type: 'host-delegate', targetParticipantId });
  }

  function removeParticipant(participantId: string) {
    wsClient?.send({ type: 'host-remove-participant', participantId });
  }

  function requestHost() {
    wsClient?.send({ type: 'request-host' });
  }

  function declineHostRequest() {
    wsClient?.send({ type: 'host-request-decline' });
  }
</script>

<Modal {open} {onClose} title="Settings">
  <div class="tab-strip">
    {#each TABS as tab (tab.id)}
      <Button variant={activeTab === tab.id ? 'riot' : 'ghost'} label={tab.label} onclick={() => (activeTab = tab.id)} />
    {/each}
  </div>

  {#if activeTab === 'people'}
    {#if session}
      <span class="section-label">Participants</span>
      <ul class="list">
        {#each session.participants as p (p.id)}
          {@const isSelf = p.id === $clientStore.selfParticipantId}
          {@const isPendingRow = session.pendingHostRequest === p.id}
          {@const partLabel =
            p.selectedPart === 'lyrics'
              ? 'Lyrics'
              : p.selectedPart === null
                ? undefined
                : ((idx) => (idx >= 0 && partNames[idx] ? formatPartDisplayName(partNames[idx]) : undefined))(
                  session.availableParts.findIndex((ap) => ap.trackIndex === p.selectedPart),
                )}
          <!-- T003: "HOST" text badge → ListRow's crown icon (host prop). -->
          <ListRow label={p.displayName} sublabel={partLabel} host={p.role === 'host'}>
            {#if isPendingRow && isHost}
              <Button variant="ghost" label="Decline" onclick={declineHostRequest} />
            {:else if isPendingRow}
              <span class="hint">Requesting host</span>
            {:else}
              <ReadinessBadge readiness={p.readiness} connected={p.connectionStatus === 'connected'} />
            {/if}
            {#if isHost && !isSelf}
              <Button variant="ghost" label="Make host" onclick={() => delegateHost(p.id)} />
              <Button variant="ghost" label="Remove" onclick={() => removeParticipant(p.id)} />
            {/if}
            {#if !isHost && isSelf}
              <Button variant="ghost" label="Request to become host" disabled={session.pendingHostRequest !== null} onclick={requestHost} />
            {/if}
          </ListRow>
        {/each}
      </ul>
    {:else}
      <p class="hint">Connecting…</p>
    {/if}
  {:else if activeTab === 'playback'}
    {#if session}
      <!-- Start marker: the readout is for everyone, the controls host-only. -->
      <span class="section-label">Start marker <span class="host-badge" title="Only the host can change this">Host</span></span>
      {#if session.startMarkerBar !== null}
        <p class="hint">Stop returns to bar {session.startMarkerBar}.</p>
      {:else}
        <p class="hint">No start marker. Stop returns to bar 1.</p>
      {/if}
      {#if isHost}
        <div class="control-row">
          <input type="number" min="1" step="1" bind:value={startMarkerInput} class="bar-input" aria-label="Start marker bar" />
          <Button variant="ghost" label="Set start marker" onclick={setStartMarker} />
          <Button variant="ghost" label="Clear start marker" onclick={clearStartMarker} />
        </div>
        <p class="hint">Picking a song sets this from the song's default start bar, if it has one. Clicking the tab while stopped moves everyone's cursor for the next Start, without changing the marker.</p>
      {:else}
        <p class="hint host-only-hint">Only the host can change this.</p>
      {/if}

      <span class="section-label">Early stop point <span class="host-badge" title="Only the host can change this">Host</span></span>
      {#if session.earlyStopTick === null}
        <p class="hint">No early stop point. Playback runs to the end of the song.</p>
      {:else if earlyStopBar !== null}
        <p class="hint">Playback stops after bar {earlyStopBar}.</p>
      {:else}
        <p class="hint">The host has set an early stop point.</p>
      {/if}
      {#if isHost}
        <div class="control-row">
          <input type="number" min="1" max={lastBar || undefined} step="1" bind:value={earlyStopInput} class="bar-input" aria-label="Early stop bar" disabled={!bars} />
          <Button variant="ghost" label="Set early-stop point" disabled={!bars} onclick={setEarlyStop} />
          <Button variant="ghost" label="Clear early-stop point" onclick={clearEarlyStop} />
        </div>
        <p class="hint">Everyone stops at the end of this bar, and the tab past it is dimmed.{#if !bars} Pick your part first, so the song is loaded and bars can be counted.{/if}</p>
      {:else}
        <p class="hint host-only-hint">Only the host can change this.</p>
      {/if}

      <span class="section-label">Lobby cursor <span class="host-badge" title="Only the host can change this">Host</span></span>
      {#if session.lobbyCursorTick === null}
        <p class="hint">No lobby cursor set.</p>
      {:else if lobbyCursorBar !== null}
        <p class="hint">Host is pointing at bar {lobbyCursorBar}.</p>
      {:else}
        <p class="hint">The host is pointing at a spot in the song.</p>
      {/if}
      {#if isHost}
        <div class="control-row">
          <input type="number" min="1" max={lastBar || undefined} step="1" bind:value={lobbyCursorInput} class="bar-input" aria-label="Lobby cursor bar" disabled={!bars} />
          <Button variant="ghost" label="Set lobby cursor" disabled={!bars} onclick={setLobbyCursor} />
          <Button variant="ghost" label="Clear" onclick={clearLobbyCursor} />
          <Button
            variant={session.spotlightMode ? 'riot' : 'ghost'}
            label={session.spotlightMode ? 'Spotlight mode: on' : 'Spotlight mode: off'}
            onclick={toggleSpotlightMode}
          />
        </div>
        <p class="hint">
          Spotlight mode forces every participant's view to follow the lobby cursor. Off: it's just a marker — cursor position and Spotlight state both reset when playback starts.{#if !bars} Pick your part first, so the song is loaded and bars can be counted.{/if}
        </p>
      {:else}
        {#if session.spotlightMode}
          <p class="hint">Spotlight is on: your view follows the host's cursor.</p>
        {/if}
        <p class="hint host-only-hint">Only the host can change this.</p>
      {/if}
    {:else}
      <p class="hint">Connecting…</p>
    {/if}
  {:else if activeTab === 'view'}
    <span class="section-label">Theme</span>
    <div class="control-row">
      <Button variant="ghost" label={`Theme: ${THEME_FAMILY_LABELS[themeFamily]}`} onclick={toggleThemeFamily} />
      <Button variant="ghost" label={themeMode === 'dark' ? 'Light mode' : 'Dark mode'} onclick={toggleThemeMode} />
    </div>

    <!-- Bars per row: the personal choice and the host's pin for everyone,
         in one group (host-mandated-bars-per-row-layout). -->
    <span class="section-label">Bars per row</span>
    <span class="sub-label">Just you</span>
    <div class="control-row" role="group" aria-label="Your bars per row">
      <Button variant={barsPerRow === null ? 'riot' : 'ghost'} label="Auto" onclick={() => setBarsPerRow(null)} />
      {#each BARS_PER_ROW_OPTIONS as n (n)}
        <Button variant={barsPerRow === n ? 'riot' : 'ghost'} label={String(n)} onclick={() => setBarsPerRow(n)} />
      {/each}
    </div>
    {#if session && session.hostBarsPerRow !== null}
      <p class="hint">
        {isHost ? "You've" : 'The host has'} pinned everyone to {session.hostBarsPerRow} bars per row. Your own choice comes back once {isHost ? 'you clear it' : 'they clear it'}.
      </p>
    {:else}
      <p class="hint">Only your tab layout changes.</p>
    {/if}
    {#if session && isHost}
      <span class="sub-label">For everyone <span class="host-badge" title="Only the host can change this">Host</span></span>
      <div class="control-row" role="group" aria-label="Everyone's bars per row">
        <Button variant={session.hostBarsPerRow === null ? 'riot' : 'ghost'} label="Auto" onclick={() => setHostBarsPerRow(null)} />
        {#each BARS_PER_ROW_OPTIONS as n (n)}
          <Button variant={session.hostBarsPerRow === n ? 'riot' : 'ghost'} label={String(n)} onclick={() => setHostBarsPerRow(n)} />
        {/each}
      </div>
      <p class="hint">Pins every participant's tab layout to a fixed number of bars per row, overriding each participant's own choice. "Auto" gives everyone their own choice back.</p>
    {/if}

    <!-- More personal view settings (e.g. Horizontal view) go below this line. -->
    <HorizontalViewSetting />
  {:else if activeTab === 'lyrics'}
    <p class="hint">How the lyrics ticker over your tab looks and moves. Only your screen changes; the Lyrics part's full lyric sheet keeps its own layout.</p>

    <span class="section-label">Font size</span>
    <div class="control-row" role="group" aria-label="Lyrics ticker font size">
      {#each LYRICS_TICKER_FONT_SIZES as size (size)}
        <Button
          variant={lyricsTickerFontSize === size ? 'riot' : 'ghost'}
          label={size[0].toUpperCase() + size.slice(1)}
          onclick={() => setLyricsTickerFontSize(size)}
        />
      {/each}
    </div>

    <span class="section-label">Position</span>
    <div class="control-row" role="group" aria-label="Lyrics ticker position">
      {#each LYRICS_TICKER_POSITIONS as position (position)}
        <Button
          variant={lyricsTickerPosition === position ? 'riot' : 'ghost'}
          label={position[0].toUpperCase() + position.slice(1)}
          onclick={() => setLyricsTickerPosition(position)}
        />
      {/each}
    </div>

    <span class="section-label">Scrolling</span>
    <div class="control-row" role="group" aria-label="Lyrics ticker scrolling">
      {#each LYRICS_TICKER_SCROLLS as option (option.value)}
        <Button variant={lyricsTickerScroll === option.value ? 'riot' : 'ghost'} label={option.label} onclick={() => setLyricsTickerScroll(option.value)} />
      {/each}
    </div>
    <p class="hint">
      {#if lyricsTickerScroll === 'glide'}
        The words glide past a fixed line, each reaching it as it's sung, as in the horizontal view.
      {:else if lyricsTickerScroll === 'constant'}
        The strip moves with every syllable.
      {:else if lyricsTickerScroll === 'edge'}
        The strip holds still and turns a page when the words reach its edge.
      {:else}
        Shows one lyric line at a time, and switches when the next line starts.
      {/if}
    </p>

    {#if lyricsTickerScroll !== 'glide'}
      <span class="section-label">Anchor</span>
      <div class="control-row" role="group" aria-label="Lyrics ticker anchor">
        {#each LYRICS_TICKER_ANCHORS as option (option.value)}
          <Button variant={lyricsTickerAnchor === option.value ? 'riot' : 'ghost'} label={option.label} onclick={() => setLyricsTickerAnchor(option.value)} />
        {/each}
      </div>
      <p class="hint">Where the current word sits. Left shows more of what's coming.</p>
    {/if}

    <span class="section-label">Measure markers</span>
    <div class="control-row">
      <Button
        variant={measureMarkers ? 'riot' : 'ghost'}
        label={measureMarkers ? 'Measure markers: On' : 'Measure markers: Off'}
        onclick={toggleMeasureMarkers}
      />
    </div>
    <p class="hint">Shows measure-boundary lines and numbers in the lyrics ticker.</p>
  {:else}
    {#if session && recordingCapable}
      <span class="section-label">Audio source <span class="host-badge" title="Only the host can change this">Host</span></span>
      {#if isHost}
        <div class="control-row">
          <Button
            variant={session.playbackSource === 'synth' ? 'riot' : 'ghost'}
            label="Synth"
            disabled={playbackRunning}
            onclick={() => setPlaybackSource('synth')}
          />
          <Button
            variant={session.playbackSource === 'recording' ? 'riot' : 'ghost'}
            label="Recording"
            disabled={playbackRunning}
            onclick={() => setPlaybackSource('recording')}
          />
        </div>
        <p class="hint">
          {#if playbackRunning}
            Stop playback to change the audio source.
          {:else}
            Everyone hears the {session.playbackSource === 'recording' ? 'real recording' : 'synthesizer'}.
          {/if}
        </p>
      {:else}
        <p class="hint">Audio source: {session.playbackSource === 'recording' ? 'Recording' : 'Synth'} (set by host).</p>
      {/if}
    {/if}

    {#if session}
      <span class="section-label">Count-in <span class="host-badge" title="Only the host can change this">Host</span></span>
      {#if isHost}
        <div class="control-row">
          <Button
            variant={session.countInEnabled ? 'riot' : 'ghost'}
            label={session.countInEnabled ? 'Count-in: On' : 'Count-in: Off'}
            onclick={toggleCountIn}
          />
        </div>
        <p class="hint">Everyone hears a bar of clicks before playback starts.</p>
      {:else}
        <p class="hint">Count-in is {session.countInEnabled ? 'on' : 'off'} for everyone. Only the host can change this.</p>
      {/if}
    {/if}

    <span class="section-label">Metronome</span>
    <div class="control-row">
      <Button
        variant={metronome ? 'riot' : 'ghost'}
        label={metronome ? 'Metronome: On' : 'Metronome: Off'}
        onclick={toggleMetronome}
      />
    </div>
    {#if recordingMode}
      <p class="hint">Only you see your beat widget — recording mode can't mix an audible click over the real recording (alphaTab limitation).</p>
    {:else}
      <p class="hint">Only you hear your metronome.</p>
    {/if}

    {#if session && session.availableParts.length > 0}
      <span class="section-label">Tracks</span>
      <div class="control-row">
        <Button
          variant="ghost"
          label={allMuted ? 'Unmute all' : 'Mute all'}
          disabled={recordingMode}
          onclick={toggleMuteAll}
          testId="mute-all-parts-button"
        />
      </div>
      {#each session.availableParts as part, i (part.trackIndex)}
        <TrackRow
          display={partNames[i] ?? { instrument: part.instrumentName, detail: null }}
          muted={!!trackMutes[part.trackIndex]}
          disabled={recordingMode}
          onToggleMute={() => toggleTrackMute(part.trackIndex)}
          onSolo={() => soloTrack(part.trackIndex)}
        />
      {/each}
      {#if recordingMode}
        <p class="hint">{RECORDING_DISABLED_REASON}</p>
      {:else}
        <p class="hint">Only you don't hear muted parts — everyone else still does.</p>
      {/if}
    {/if}
  {/if}
</Modal>

<style>
  .tab-strip {
    display: flex;
    gap: var(--space-1);
    margin-bottom: var(--space-4);
  }

  /* Cells grow to fill the row, each sized from its own label (five
     labels don't fit in equal fifths at 360px, "Playback" being the
     longest), so the strip reads as one segmented control; the
     section-label type size keeps all five labels on one line down to
     360px-wide screens. Targets .btn-wrap (Button.svelte's outer span,
     the actual flex item since it wraps every .btn) for sizing, and the
     nested .btn for padding/font-size — .btn itself is a grandchild now,
     not a direct child of .tab-strip. */
  .tab-strip > :global(.btn-wrap) {
    flex: 1 1 auto;
    min-width: 0;
  }
  .tab-strip > :global(.btn-wrap) > :global(.btn) {
    width: 100%;
    min-width: 0;
    padding-inline: var(--space-1);
    font-size: 0.6875rem;
  }

  .section-label {
    display: block;
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--ink-dim);
    margin: var(--space-4) 0 var(--space-2);
  }
  .section-label:first-child {
    margin-top: 0;
  }

  /* A sub-group inside a section (Bars per row › For everyone). */
  .sub-label {
    display: block;
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--ink-dim);
    margin: var(--space-3) 0 var(--space-2);
  }

  /* Host-only marker on a section label (settings-menu-reorganization):
     who can change a control is shown on the control, for everyone. */
  .host-badge {
    display: inline-block;
    margin-left: var(--space-2);
    padding: 0 var(--space-1);
    border: 1px solid var(--border);
    border-radius: 2px;
    font-size: 0.625rem;
    letter-spacing: 0.08em;
    vertical-align: middle;
  }

  .list {
    list-style: none;
    margin: 0;
    padding: 0;
    border-top: 1px solid var(--border);
  }

  .hint {
    color: var(--ink-dim);
    font-size: 0.875rem;
  }

  .control-row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    align-items: center;
  }

  .bar-input {
    font-family: var(--font-mono);
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--ink);
    padding: var(--space-2);
    width: 6rem;
  }
</style>
