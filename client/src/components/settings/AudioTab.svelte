<script lang="ts">
  // Settings › Audio (ui.md Settings): what you hear. Self-contained: reads
  // the session from clientStore and sends its own WS messages, so any shell
  // can place it.
  import './settings-panel.css';
  import { clientStore, isHost, isRunning, partNames, selectedSong } from '../../session/store';
  import Button from '../Button.svelte';
  import TrackRow from '../TrackRow.svelte';
  import SettingSection from './SettingSection.svelte';
  import ToggleButton from './ToggleButton.svelte';
  import { audibleMetronome, mutedByDefault, trackMute, trackMutes, visualMetronome } from '../../preferences/preferences';
  import { readable } from 'svelte/store';
  import { isRecordingCapable, type PlaybackSource } from '@sync-tab-scroll/shared';

  const session = $derived($clientStore.session);
  const wsClient = $derived($clientStore.wsClient);

  // T017: the "Audio source" control is offered only for a recording-capable
  // selected song (non-null recordingPath AND syncPoints — isRecordingCapable,
  // datamodel.md), and is disabled while playback is running, mirroring the
  // server's own playback-source-set rejection so the UI never offers an action
  // the server will refuse.
  const recordingCapable = $derived(isRecordingCapable($selectedSong ?? null));

  // T018: in recording mode alphaTab plays a single mixed backing track and
  // cannot mix synth audio with it (upstream #1961), so per-part mute/solo,
  // Mute all and the audible metronome have no effect. Their controls are
  // replaced by an explanatory reason rather than shown disabled
  // (feedback-settings-playback-and-view-tabs-5d21 F006/F007, ui.md).
  const recordingMode = $derived(session?.playbackSource === 'recording');
  const RECORDING_DISABLED_REASON = 'Unavailable while playing the real recording — it is a single mixed track.';

  // Personal, this-device-only "mute parts" preference (preferences.ts
  // `trackMute`), keyed per song+track: a mute choice for one song's track
  // must not carry over to a different song's differently-indexed track.
  // The live engine follows each one itself.
  const songId = $derived(session?.selectedSong ?? null);
  const parts = $derived(session?.availableParts ?? []);
  const NO_MUTES = readable<Record<number, boolean>>({});
  const mutesStore = $derived(songId ? trackMutes(songId, parts.map((p) => p.trackIndex), parts) : NO_MUTES);
  // Parts the band doesn't play (`CatalogPart.unused`) are listed last, under
  // their own heading; they start muted (preferences.ts mutedByDefault). Each
  // keeps its index in availableParts, which $partNames follows.
  const indexedParts = $derived(parts.map((part, i) => ({ part, i })));
  const playedParts = $derived(indexedParts.filter(({ part }) => !part.unused));
  const unusedParts = $derived(indexedParts.filter(({ part }) => part.unused));
  const mutes = $derived($mutesStore);

  function setMuted(trackIndex: number, muted: boolean) {
    if (songId) trackMute(songId, trackIndex, mutedByDefault(parts, trackIndex)).set(muted);
  }

  // Two personal, this-device-only settings (feedback-settings-playback-and-
  // view-tabs-5d21 F007): the visual metronome (the Bar's beat widget) and
  // the audible one (alphaTab's click, which the live engine follows).
  // Never a WS send. In recording mode alphaTab can't layer a synth click
  // over the backing track (upstream #1961), so the audible control is
  // replaced by a note; the visual one stays
  // (feedback-recording-mode-metronome-lock-reconsidered-c415 F001).

  function toggleTrackMute(trackIndex: number) {
    if (recordingMode) return; // T018: per-part mute has no effect on a mixed backing track
    setMuted(trackIndex, !mutes[trackIndex]);
  }

  // "Solo" (T005, ui.md Tracks tab): no new persisted concept — an ordinary
  // batch mute-state change through the same per-song+track preference as
  // toggleTrackMute, applied to every other part at once (muted) while the
  // soloed part is left unmuted.
  function soloTrack(soloTrackIndex: number) {
    if (recordingMode) return; // T018
    for (const part of parts) setMuted(part.trackIndex, part.trackIndex !== soloTrackIndex);
  }

  // "Mute all" (feature mute-all-parts-button, ui.md Tracks tab): one
  // batch over every part — the exact mechanism soloTrack uses — never a
  // new mute state. Simple toggle (plan OQ2 default): when everything is
  // already muted it unmutes all. Count-in/metronome are
  // countInVolume/metronomeVolume, not track channels, so they are
  // structurally untouched here.
  const allMuted = $derived(parts.length > 0 && parts.every((p) => mutes[p.trackIndex]));

  function toggleMuteAll() {
    if (recordingMode) return; // T018
    const muted = !allMuted;
    for (const part of parts) setMuted(part.trackIndex, muted);
  }

  // T017: host-only session-wide audio-source switch (datamodel.md
  // Session.playbackSource). Guarded against sending while playback runs — the
  // control is also disabled in that state, but the guard keeps the send honest.
  function setPlaybackSource(source: PlaybackSource) {
    if ($isRunning) return;
    wsClient?.send({ type: 'playback-source-set', source });
  }
</script>

<div class="settings-panel">
  {#if session && recordingCapable}
    <SettingSection label="Audio source" hostOnly />
    {#if $isHost}
      <div class="control-row">
        <Button
          variant={session.playbackSource === 'synth' ? 'riot' : 'ghost'}
          label="Synth"
          disabled={$isRunning}
          onclick={() => setPlaybackSource('synth')}
        />
        <Button
          variant={session.playbackSource === 'recording' ? 'riot' : 'ghost'}
          label="Recording"
          disabled={$isRunning}
          onclick={() => setPlaybackSource('recording')}
        />
      </div>
      <p class="hint">
        {#if $isRunning}
          Stop playback to change the audio source.
        {:else}
          Everyone hears the {session.playbackSource === 'recording' ? 'real recording' : 'synthesizer'}.
        {/if}
      </p>
    {:else}
      <p class="hint">Audio source: {session.playbackSource === 'recording' ? 'Recording' : 'Synth'} (set by host).</p>
    {/if}
  {/if}

  <SettingSection label="Metronome" />
  <div class="control-row" role="group" aria-label="Metronome">
    <ToggleButton label="Visual" on={$visualMetronome} onclick={() => visualMetronome.update((on) => !on)} />
    {#if !recordingMode}
      <ToggleButton label="Audible" on={$audibleMetronome} onclick={() => audibleMetronome.update((on) => !on)} />
    {/if}
  </div>
  {#if recordingMode}
    <p class="hint">Visual pulses the beat widget on every beat. Only you see it.</p>
    <p class="hint">The audible metronome isn't available while playing the recording.</p>
  {:else}
    <p class="hint">Visual pulses the beat widget on every beat; Audible plays a click. Only you see and hear your metronome.</p>
  {/if}

  {#if session && session.availableParts.length > 0}
    <SettingSection label="Tracks" />
    {#if recordingMode}
      <p class="hint">{RECORDING_DISABLED_REASON}</p>
    {:else}
      <div class="control-row">
        <Button variant="ghost" label={allMuted ? 'Unmute all' : 'Mute all'} onclick={toggleMuteAll} testId="mute-all-parts-button" />
      </div>
      {#each playedParts as { part, i } (part.trackIndex)}
        <TrackRow
          display={$partNames[i] ?? { instrument: part.instrumentName, detail: null }}
          muted={!!mutes[part.trackIndex]}
          onToggleMute={() => toggleTrackMute(part.trackIndex)}
          onSolo={() => soloTrack(part.trackIndex)}
        />
      {/each}
      {#if unusedParts.length > 0}
        <p class="hint unused-heading">Not played by the band (muted at first):</p>
        {#each unusedParts as { part, i } (part.trackIndex)}
          <TrackRow
            display={$partNames[i] ?? { instrument: part.instrumentName, detail: null }}
            muted={!!mutes[part.trackIndex]}
            onToggleMute={() => toggleTrackMute(part.trackIndex)}
            onSolo={() => soloTrack(part.trackIndex)}
          />
        {/each}
      {/if}
      <p class="hint">Only you don't hear muted parts — everyone else still does.</p>
    {/if}
  {/if}
</div>
