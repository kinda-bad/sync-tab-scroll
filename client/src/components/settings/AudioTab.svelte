<script lang="ts">
  // Settings › Audio (ui.md Settings): what you hear. Self-contained: reads
  // the session from clientStore and sends its own WS messages, so any shell
  // can place it.
  import './settings-panel.css';
  import { clientStore } from '../../store';
  import Button from '../Button.svelte';
  import TrackRow from '../TrackRow.svelte';
  import {
    loadStoredAudibleMetronome,
    loadStoredVisualMetronome,
    persistAudibleMetronome,
    persistVisualMetronome,
  } from '../../metronome-preference';
  import { loadStoredTrackMute, persistTrackMute } from '../../track-mute-preference';
  import { setEngineMetronome, setEngineTrackMute } from '../../playback-engine';
  import { partDisplayNames } from '../../part-display-name';
  import { isRecordingCapable } from '@sync-tab-scroll/shared';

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

  // Instrument-prominent part labels (ui.md part-name display rule),
  // index-aligned with session.availableParts.
  $: partNames = partDisplayNames((session?.availableParts ?? []).map((p) => p.instrumentName));

  // Personal, this-device-only "mute parts" preference (track-mute-preference.ts),
  // keyed per song+track, so recomputed whenever the loaded session (and thus
  // its selectedSong/availableParts) changes.
  let trackMutes: Record<number, boolean> = {};
  $: if (session?.selectedSong) {
    const songId = session.selectedSong;
    trackMutes = Object.fromEntries(session.availableParts.map((p) => [p.trackIndex, loadStoredTrackMute(songId, p.trackIndex)]));
  }

  // Two personal, this-device-only settings (feedback-settings-playback-and-
  // view-tabs-5d21 F007): the visual metronome (the Bar's beat widget, via
  // visualMetronomeStore) and the audible one (alphaTab's click, applied to
  // the live engine at once). Never a WS send. In recording mode alphaTab
  // can't layer a synth click over the backing track (upstream #1961), so
  // the audible control is replaced by a note; the visual one stays
  // (feedback-recording-mode-metronome-lock-reconsidered-c415 F001).
  let visualMetronome = loadStoredVisualMetronome();
  let audibleMetronome = loadStoredAudibleMetronome();
  function toggleVisualMetronome() {
    visualMetronome = !visualMetronome;
    persistVisualMetronome(visualMetronome);
  }
  function toggleAudibleMetronome() {
    audibleMetronome = !audibleMetronome;
    persistAudibleMetronome(audibleMetronome);
    setEngineMetronome(audibleMetronome);
  }

  // Keyed per (songId, trackIndex): a mute choice for one song's track must
  // not carry over to a different song's differently-indexed track.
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
</script>

<div class="settings-panel">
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
  <div class="control-row" role="group" aria-label="Metronome">
    <Button
      variant={visualMetronome ? 'riot' : 'ghost'}
      label={visualMetronome ? 'Visual: On' : 'Visual: Off'}
      onclick={toggleVisualMetronome}
    />
    {#if !recordingMode}
      <Button
        variant={audibleMetronome ? 'riot' : 'ghost'}
        label={audibleMetronome ? 'Audible: On' : 'Audible: Off'}
        onclick={toggleAudibleMetronome}
      />
    {/if}
  </div>
  {#if recordingMode}
    <p class="hint">The audible metronome isn't available while playing the recording.</p>
  {/if}
  <p class="hint">Visual pulses the beat widget on every beat; Audible plays a click. Only you see and hear your metronome.</p>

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
</div>
