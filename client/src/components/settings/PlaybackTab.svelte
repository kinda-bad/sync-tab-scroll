<script lang="ts">
  // Settings › Playback (ui.md Settings): where a run-through starts, stops
  // and points. Self-contained: reads the session from clientStore and sends
  // its own WS messages, so any shell can place it.
  import './settings-panel.css';
  import { tick } from 'svelte';
  import { clientStore, isHost, selfParticipant } from '../../session/store';
  import Button from '../Button.svelte';
  import MeasureField from './MeasureField.svelte';
  import SettingSection from './SettingSection.svelte';
  import ToggleButton from './ToggleButton.svelte';
  import { debounce } from '../../debounce';
  import { barTickMap, barAtTick, barCount, barEndTick, barStartTick } from '../../playback/bar-tick';
  import { startMeasurePick, type MeasurePickTarget } from '../../playback/measure-pick';

  const session = $derived($clientStore.session);
  const wsClient = $derived($clientStore.wsClient);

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
  const bars = $derived($barTickMap);
  const lastBar = $derived(bars ? barCount(bars) : 0);
  const lobbyCursorBar = $derived(bars && session?.lobbyCursorTick != null ? barAtTick(bars, session.lobbyCursorTick) : null);
  // The early stop tick is the END of its bar ("stop after bar N"), so the
  // bar it names is the one playing just before it.
  const earlyStopBar = $derived(bars && session?.earlyStopTick != null ? barAtTick(bars, session.earlyStopTick - 1) : null);
  const startMarkerBar = $derived(session?.startMarkerBar ?? null);

  // Each bar input shows its session value, and 1 when that's cleared (user,
  // 2026-11-28). Typing overrides it; only a change of the session value
  // itself (a primitive, so an unrelated session update doesn't count)
  // resets it.
  let startMarkerInput = $derived(startMarkerBar ?? 1);
  let lobbyCursorInput = $derived(lobbyCursorBar ?? 1);
  let earlyStopInput = $derived(earlyStopBar ?? 1);

  // Pick from the tab (pick-measure-from-tab, ui.md): needs a tab on this
  // device to click — a loaded song, and an instrument part (the Lyrics
  // part's engine is headless: bars, but no staff).
  const onLyricsPart = $derived($selfParticipant?.selectedPart === 'lyrics');
  const pickDisabled = $derived(!bars || onLyricsPart);

  // Fills the input with the picked bar and focuses it; never presses Set.
  // A cancelled pick leaves the input, typing included, as it was. The
  // Menu is hidden until the pick ends, so focus waits for it to show.
  async function pickInto(target: MeasurePickTarget, inputId: string, assign: (bar: number) => void) {
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const bar = await startMeasurePick(target);
    if (bar !== null) assign(bar);
    await tick();
    // The input with its new bar, or the pick button again after a cancel
    // (gone, with the Menu, if closing it was the cancel).
    const focusTo = bar !== null ? document.getElementById(inputId) : trigger;
    if (focusTo?.isConnected) focusTo.focus();
  }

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
  // WS-set pattern, mirroring lobby cursor's input/set/clear shape.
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
  function setStartMarker() {
    wsClient?.send({ type: 'start-marker-set', bar: startMarkerInput });
  }
  function clearStartMarker() {
    wsClient?.send({ type: 'start-marker-set', bar: null });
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
    {#if !$isHost}
      <p class="hint host-only-hint">Only the host can change these.</p>
    {:else if onLyricsPart}
      <p class="hint">Pick an instrument part to pick from the tab.</p>
    {/if}

    <SettingSection label="Start marker" hostOnly>
      {#if session.startMarkerBar !== null}
        <p class="hint">Stop returns to bar {session.startMarkerBar}.</p>
      {:else}
        <p class="hint">No start marker. Stop returns to bar 1.</p>
      {/if}
      {#if $isHost}
        <div class="control-row">
          <MeasureField
            id="settings-start-marker"
            bind:value={startMarkerInput}
            ariaLabel="Start marker measure"
            pickLabel="Pick start marker measure from the tab"
            {pickDisabled}
            onPick={() => pickInto('start-marker', 'settings-start-marker', (bar) => (startMarkerInput = bar))}
          />
          <Button variant="ghost" label="Set start marker" onclick={setStartMarker} />
          <Button variant="ghost" label="Clear start marker" onclick={clearStartMarker} />
        </div>
        <p class="hint">Picking a song sets this from the song's default start bar, if it has one. Clicking the tab while stopped moves everyone's cursor for the next Start, without changing the marker.</p>
      {/if}
    </SettingSection>

    <SettingSection label="Count-in" hostOnly>
      {#if $isHost}
        <div class="control-row">
          <ToggleButton label="Count-in" on={session.countInEnabled} onclick={toggleCountIn} />
        </div>
        <p class="hint">Everyone hears a bar of clicks before playback starts.</p>
      {:else}
        <p class="hint">Count-in is {session.countInEnabled ? 'on' : 'off'} for everyone.</p>
      {/if}
    </SettingSection>

    <SettingSection label="Early stop point" hostOnly>
      {#if session.earlyStopTick === null}
        <p class="hint">No early stop point. Playback runs to the end of the song.</p>
      {:else if earlyStopBar !== null}
        <p class="hint">Playback stops after bar {earlyStopBar}.</p>
      {:else}
        <p class="hint">The host has set an early stop point.</p>
      {/if}
      {#if $isHost}
        <div class="control-row">
          <MeasureField
            id="settings-early-stop"
            bind:value={earlyStopInput}
            max={lastBar || undefined}
            ariaLabel="Early stop measure"
            disabled={!bars}
            pickLabel="Pick early stop measure from the tab"
            {pickDisabled}
            onPick={() => pickInto('early-stop', 'settings-early-stop', (bar) => (earlyStopInput = bar))}
          />
          <Button variant="ghost" label="Set early-stop point" disabled={!bars} onclick={setEarlyStop} />
          <Button variant="ghost" label="Clear early-stop point" onclick={clearEarlyStop} />
        </div>
        <p class="hint">Everyone stops at the end of this bar, and the tab past it is dimmed.{#if !bars} Pick your part first, so the song is loaded and bars can be counted.{/if}</p>
      {/if}
    </SettingSection>

    <SettingSection label="Lobby cursor" hostOnly>
      {#if session.lobbyCursorTick === null}
        <p class="hint">No lobby cursor set.</p>
      {:else if lobbyCursorBar !== null}
        <p class="hint">Host is pointing at bar {lobbyCursorBar}.</p>
      {:else}
        <p class="hint">The host is pointing at a spot in the song.</p>
      {/if}
      {#if $isHost}
        <div class="control-row">
          <MeasureField
            id="settings-lobby-cursor"
            bind:value={lobbyCursorInput}
            max={lastBar || undefined}
            ariaLabel="Lobby cursor measure"
            disabled={!bars}
            pickLabel="Pick lobby cursor measure from the tab"
            {pickDisabled}
            onPick={() => pickInto('lobby-cursor', 'settings-lobby-cursor', (bar) => (lobbyCursorInput = bar))}
          />
          <Button variant="ghost" label="Set lobby cursor" disabled={!bars} onclick={setLobbyCursor} />
          <Button variant="ghost" label="Clear" onclick={clearLobbyCursor} />
        </div>
        <p class="hint">Points everyone at a bar before playback starts. It resets when playback starts.{#if !bars} Pick your part first, so the song is loaded and bars can be counted.{/if}</p>
      {/if}
    </SettingSection>

    <SettingSection label="Spotlight mode" hostOnly>
      {#if $isHost}
        <div class="control-row">
          <ToggleButton label="Spotlight mode" on={session.spotlightMode} onclick={toggleSpotlightMode} />
        </div>
        <p class="hint">Spotlight mode forces every participant's view to follow the lobby cursor. Off: it's just a marker — cursor position and Spotlight state both reset when playback starts.</p>
      {:else if session.spotlightMode}
        <p class="hint">Spotlight is on: your view follows the host's cursor.</p>
      {:else}
        <p class="hint">Spotlight is off: you can look around the tab on your own.</p>
      {/if}
    </SettingSection>
  {:else}
    <p class="hint">Connecting…</p>
  {/if}
</div>
