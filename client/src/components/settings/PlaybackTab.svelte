<script lang="ts">
  // Settings › Playback (ui.md Settings): where a run-through starts, stops
  // and points. Self-contained: reads the session from clientStore and sends
  // its own WS messages, so any shell can place it.
  import './settings-panel.css';
  import { clientStore } from '../../store';
  import Button from '../Button.svelte';
  import { debounce } from '../../debounce';
  import { barTickMap, barAtTick, barCount, barEndTick, barStartTick } from '../../bar-tick';

  $: session = $clientStore.session;
  $: wsClient = $clientStore.wsClient;
  $: isHost = session?.hostId === $clientStore.selfParticipantId;

  let lobbyCursorInput = 1;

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

  // Count-in (feedback-settings-playback-and-view-tabs-5d21 F008): moved
  // here from Audio, with the other run-through settings. Host-only session
  // setting, Session.countInEnabled.
  function toggleCountIn() {
    wsClient?.send({ type: 'count-in-set', enabled: !session?.countInEnabled });
  }

  function toggleSpotlightMode() {
    wsClient?.send({ type: 'spotlight-mode-set', enabled: !session?.spotlightMode });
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
</script>

<!-- Playback (feedback-settings-playback-and-view-tabs-5d21 F001/F002/F008):
     sections in the order of a run-through — where it starts, the count-in
     before it, where it stops — then pointing at a bar and Spotlight. Each
     section is a readout for everyone plus, for the host, its controls; a
     non-host gets one note for the whole tab instead of one per section.
     Every bar input carries a visible "Measure" label. -->
<div class="settings-panel">
  {#if session}
    {#if !isHost}
      <p class="hint host-only-hint">Only the host can change these.</p>
    {/if}

    <span class="section-label">Start marker <span class="host-badge" title="Only the host can change this">Host</span></span>
    {#if session.startMarkerBar !== null}
      <p class="hint">Stop returns to bar {session.startMarkerBar}.</p>
    {:else}
      <p class="hint">No start marker. Stop returns to bar 1.</p>
    {/if}
    {#if isHost}
      <div class="control-row">
        <span class="measure-field">
          <label class="field-label" for="settings-start-marker">Measure</label>
          <input id="settings-start-marker" type="number" min="1" step="1" bind:value={startMarkerInput} class="bar-input" aria-label="Start marker measure" />
        </span>
        <Button variant="ghost" label="Set start marker" onclick={setStartMarker} />
        <Button variant="ghost" label="Clear start marker" onclick={clearStartMarker} />
      </div>
      <p class="hint">Picking a song sets this from the song's default start bar, if it has one. Clicking the tab while stopped moves everyone's cursor for the next Start, without changing the marker.</p>
    {/if}

    <span class="section-label">Count-in <span class="host-badge" title="Only the host can change this">Host</span></span>
    {#if isHost}
      <div class="control-row">
        <Button variant={session.countInEnabled ? 'riot' : 'ghost'} label={session.countInEnabled ? 'Count-in: On' : 'Count-in: Off'} onclick={toggleCountIn} />
      </div>
      <p class="hint">Everyone hears a bar of clicks before playback starts.</p>
    {:else}
      <p class="hint">Count-in is {session.countInEnabled ? 'on' : 'off'} for everyone.</p>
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
        <span class="measure-field">
          <label class="field-label" for="settings-early-stop">Measure</label>
          <input id="settings-early-stop" type="number" min="1" max={lastBar || undefined} step="1" bind:value={earlyStopInput} class="bar-input" aria-label="Early stop measure" disabled={!bars} />
        </span>
        <Button variant="ghost" label="Set early-stop point" disabled={!bars} onclick={setEarlyStop} />
        <Button variant="ghost" label="Clear early-stop point" onclick={clearEarlyStop} />
      </div>
      <p class="hint">Everyone stops at the end of this bar, and the tab past it is dimmed.{#if !bars} Pick your part first, so the song is loaded and bars can be counted.{/if}</p>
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
        <span class="measure-field">
          <label class="field-label" for="settings-lobby-cursor">Measure</label>
          <input id="settings-lobby-cursor" type="number" min="1" max={lastBar || undefined} step="1" bind:value={lobbyCursorInput} class="bar-input" aria-label="Lobby cursor measure" disabled={!bars} />
        </span>
        <Button variant="ghost" label="Set lobby cursor" disabled={!bars} onclick={setLobbyCursor} />
        <Button variant="ghost" label="Clear" onclick={clearLobbyCursor} />
      </div>
      <p class="hint">Points everyone at a bar before playback starts. It resets when playback starts.{#if !bars} Pick your part first, so the song is loaded and bars can be counted.{/if}</p>
    {/if}

    <span class="section-label">Spotlight mode <span class="host-badge" title="Only the host can change this">Host</span></span>
    {#if isHost}
      <div class="control-row">
        <Button
          variant={session.spotlightMode ? 'riot' : 'ghost'}
          label={session.spotlightMode ? 'Spotlight mode: on' : 'Spotlight mode: off'}
          onclick={toggleSpotlightMode}
        />
      </div>
      <p class="hint">Spotlight mode forces every participant's view to follow the lobby cursor. Off: it's just a marker — cursor position and Spotlight state both reset when playback starts.</p>
    {:else if session.spotlightMode}
      <p class="hint">Spotlight is on: your view follows the host's cursor.</p>
    {:else}
      <p class="hint">Spotlight is off: you can look around the tab on your own.</p>
    {/if}
  {:else}
    <p class="hint">Connecting…</p>
  {/if}
</div>

<style>
  /* Keeps a bar input next to its "Measure" label when the row wraps. */
  .measure-field {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
  }
</style>
