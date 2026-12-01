<script lang="ts">
  import { onMount } from 'svelte';
  import SongPartModal from '../components/SongPartModal.svelte';
  import { clientStore, initialClientState } from '../session/store';
  import { playbackPosition } from '../playback/playback-position';
  import type { WsClient } from '../session/ws-client';
  import type { CatalogSong, Catalogue, Session } from '@sync-tab-scroll/shared';

  export let session: Session;
  export let selfParticipantId: string;
  export let catalog: CatalogSong[] = [];
  export let catalogues: Catalogue[] = [];

  onMount(() => {
    const sent: unknown[] = [];
    const wsClient: WsClient = { send: (m) => sent.push(m), close: () => {} };
    (window as unknown as { __sentMessages: unknown[] }).__sentMessages = sent;
    (window as unknown as { __clientStore: typeof clientStore }).__clientStore = clientStore;
    (window as unknown as { __playbackPosition: typeof playbackPosition }).__playbackPosition = playbackPosition;

    clientStore.set({ ...initialClientState(), view: 'lobby', session, selfParticipantId, catalog, catalogues, wsClient, connectionStatus: 'connected' });
  });
</script>

<SongPartModal open={true} dismissible={false} />
