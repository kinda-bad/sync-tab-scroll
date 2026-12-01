<script lang="ts">
  import { onMount } from 'svelte';
  // Settings now live in the Menu (menu-consolidation): mount the real
  // shell, open, so its section sidebar is how a spec reaches each section.
  import Menu from '../components/Menu.svelte';
  import { clientStore, initialClientState } from '../session/store';
  import { barTickMap, type BarTickMap } from '../playback/bar-tick';
  import { cancelMeasurePick, measurePick, resolveMeasurePick } from '../playback/measure-pick';
  import { get } from 'svelte/store';
  import { startDocumentTheme } from '../preferences/theme';
  import type { WsClient } from '../session/ws-client';
  import type { CatalogSong, Session } from '@sync-tab-scroll/shared';

  export let session: Session;
  export let selfParticipantId: string;
  export let catalog: CatalogSong[] = [];
  // The loaded song's bars (bar-tick.ts), as playback-engine.ts would set
  // them once a score loads. Omitted: no song loaded on this device.
  export let barTicks: BarTickMap | null = null;

  onMount(() => {
    const sent: unknown[] = [];
    const wsClient: WsClient = { send: (m) => sent.push(m), close: () => {} };
    (window as unknown as { __sentMessages: unknown[] }).__sentMessages = sent;
    (window as unknown as { __clientStore: typeof clientStore }).__clientStore = clientStore;
    barTickMap.set(barTicks);
    // pick-measure-from-tab: stands in for the click on the tab the engine
    // binding would turn into a bar.
    const pickWin = window as unknown as { __measurePick: () => unknown; __resolveMeasurePick: (bar: number) => void; __cancelMeasurePick: () => void };
    pickWin.__measurePick = () => get(measurePick);
    pickWin.__resolveMeasurePick = resolveMeasurePick;
    pickWin.__cancelMeasurePick = cancelMeasurePick;

    clientStore.set({ ...initialClientState(), view: 'lobby', session, selfParticipantId, catalog, catalogues: [], wsClient, connectionStatus: 'connected' });

    // main.ts's bootstrap: the document palette follows the theme preference.
    return startDocumentTheme();
  });
</script>

<Menu open={true} onClose={() => {}} onLeave={() => {}} />
