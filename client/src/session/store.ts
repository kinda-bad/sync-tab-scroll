import { derived, writable, type Readable } from 'svelte/store';
import type { CatalogSong, Catalogue, Participant, Session } from '@sync-tab-scroll/shared';
import { partDisplayNames, type PartDisplayName } from '../catalog/part-display-name';
import type { WsClient, ConnectionStatus } from './ws-client';
import { resetPlaybackPosition } from '../playback/playback-position';

export type ViewState = 'landing' | 'lobby' | 'playback';

// Single reactive client store (constitution Principle I) — view routing
// state and session state live here together, not in separate ad-hoc
// stores or mutable context objects.
export interface ClientState {
  view: ViewState;
  session: Session | null;
  selfParticipantId: string | null;
  /** Songs visible to this session (a private catalogue's songs appear only once unlocked — infrastructure.md). */
  catalog: CatalogSong[];
  /** Every catalogue's client-safe metadata (id/name/public), always delivered even for a locked catalogue — drives the picker's catalogue grouping and locked indicators (ui.md). */
  catalogues: Catalogue[];
  /** The single shared WsClient (constitution Principle III) — created once on Landing form submit, read by every later view instead of each view opening its own connection. */
  wsClient: WsClient | null;
  /**
   * Whether this participant's own tab/lyrics have actually finished
   * rendering — `scoreLoaded` plus (for an instrument part) a real render
   * having happened while the container was visible (playback-engine.ts's
   * `renderedWhileVisible`, tasks-session-lifecycle-836f T008). Distinct
   * from `Participant.readiness` (cross-participant, includes SoundFont
   * load and is broadcast for everyone else's Lobby view) — this is a
   * purely local "is my own Playback view actually showing something yet"
   * signal, read by `Playback.svelte`'s loading indicator.
   */
  engineReady: boolean;
  /** Real WS connection state (ws-client.ts) — drives `ConnectionBanner.svelte`. Defaults to `'connecting'`, since a `WsClient` doesn't exist until `connect()` runs, but the very first connection attempt is already underway by the time anything could read this. */
  connectionStatus: ConnectionStatus;
  /**
   * Start negotiation modal flags (explicit-participant-readiness, ui.md
   * Explicit Readiness & Start Negotiation). `startConfirmationOpen`: the
   * host's "N participants are not yet ready, start anyway?" modal — opened
   * by `start-confirmation-needed`, closed locally on answer or Esc (Esc
   * sends nothing; the server-side negotiation stays pending).
   * `hostStartPendingOpen`: the participant's "Host wants to start, are you
   * ready?" modal — opened by `host-start-pending`, auto-dismissed by
   * `host-start-resolved` either way.
   */
  startConfirmationOpen: boolean;
  hostStartPendingOpen: boolean;
}

/** The store's state at page load: the Landing view, no session. A fresh object each call. */
export function initialClientState(): ClientState {
  return {
    view: 'landing',
    session: null,
    selfParticipantId: null,
    catalog: [],
    catalogues: [],
    wsClient: null,
    engineReady: false,
    startConfirmationOpen: false,
    hostStartPendingOpen: false,
    connectionStatus: 'connecting',
  };
}

export const clientStore = writable<ClientState>(initialClientState());

/**
 * Back to Landing with no session: the store at its initial state and the
 * hazard strip's progress at 0. Closing the socket and clearing the stored
 * session identity stay with the callers (leaveSession, and ws-client's
 * terminal removal and session-not-found handlers), which each do those
 * their own way.
 */
export function resetToLanding(): void {
  resetPlaybackPosition();
  clientStore.set(initialClientState());
}

// Values derived from the session for this participant (constitution
// Principle I): one definition each, read as `$isHost` and so on, rather
// than recomputed in every component that needs one.

/** This participant's own entry in the session, once joined. */
export const selfParticipant: Readable<Participant | undefined> = derived(clientStore, (s) =>
  s.session?.participants.find((p) => p.id === s.selfParticipantId),
);

/** Whether this participant is the session's host. */
export const isHost: Readable<boolean> = derived(clientStore, (s) => s.session !== null && s.session.hostId === s.selfParticipantId);

/** The catalog entry of the session's selected song, when this client can see it. */
export const selectedSong: Readable<CatalogSong | undefined> = derived(clientStore, (s) =>
  s.session?.selectedSong ? s.catalog.find((song) => song.id === s.session!.selectedSong) : undefined,
);

/** The selected song's parts as displayed (ui.md part-name display rule), in `availableParts` order. */
export const partNames: Readable<PartDisplayName[]> = derived(clientStore, (s) =>
  partDisplayNames((s.session?.availableParts ?? []).map((p) => p.instrumentName)),
);

/** Whether the session's playback is running (not paused or stopped). */
export const isRunning: Readable<boolean> = derived(clientStore, (s) => s.session?.playbackState.status === 'running');
