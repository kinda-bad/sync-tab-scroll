<script lang="ts">
  import { onMount } from 'svelte';
  // Settings now live in the Menu (menu-consolidation): mount the real
  // shell, open, so its section sidebar is how a spec reaches each section.
  import Menu from '../components/Menu.svelte';
  import { clientStore, initialClientState } from '../session/store';
  import { barTickMap, type BarTickMap } from '../playback/bar-tick';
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

    clientStore.set({ ...initialClientState(), view: 'lobby', session, selfParticipantId, catalog, catalogues: [], wsClient, connectionStatus: 'connected' });

    // main.ts's bootstrap: the document palette follows the theme preference.
    return startDocumentTheme();
  });
</script>

<Menu open={true} onClose={() => {}} onLeave={() => {}} />
