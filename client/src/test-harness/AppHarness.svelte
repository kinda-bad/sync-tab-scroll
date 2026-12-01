<script lang="ts">
  import { onMount } from 'svelte';
  import App from '../App.svelte';
  import { clientStore } from '../session/store';
  import { __getEngineStateForTesting } from '../playback/playback-engine';
  import { beatWidgetState } from '../playback/beat-widget-driver';
  import { visualMetronome } from '../preferences/preferences';
  import type { WsClient } from '../session/ws-client';
  import { get } from 'svelte/store';
  import { measurePick, startMeasurePick } from '../playback/measure-pick';

  onMount(() => {
    // Records outgoing messages so CTs can assert client→server round-trips
    // (T003: the Bar's ready control sends `ready-set`).
    const sent: unknown[] = [];
    const wsClient: WsClient = { send: (m) => void sent.push(m), close: () => {} };
    (window as unknown as { __clientStore: typeof clientStore; __wsClient: WsClient; __sentMessages: unknown[] }).__clientStore = clientStore;
    (window as unknown as { __wsClient: WsClient }).__wsClient = wsClient;
    (window as unknown as { __sentMessages: unknown[] }).__sentMessages = sent;
    // Read-only handle on the engine App.svelte builds, so a CT can check
    // what the real App wiring constructed (e.g. a backing-track player).
    (window as unknown as { __getApi: () => unknown }).__getApi = () => __getEngineStateForTesting()?.api;
    // Lets a layout CT show the beat widget without a running count-in.
    (window as unknown as { __beatWidgetState: typeof beatWidgetState }).__beatWidgetState = beatWidgetState;
    (window as unknown as { __metronomeStore: typeof visualMetronome }).__metronomeStore = visualMetronome;
    // pick-measure-from-tab: starts a pick through the real controller, and reads whether one is active.
    const pickWin = window as unknown as { __startMeasurePick: () => void; __measurePick: () => unknown };
    pickWin.__startMeasurePick = () => void startMeasurePick('start-marker');
    pickWin.__measurePick = () => get(measurePick);
  });
</script>

<App />
