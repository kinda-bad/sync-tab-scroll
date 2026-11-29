import type { Session } from '@sync-tab-scroll/shared';
import type { HandlerContext } from '../context.js';
import type { SessionStore } from './session-store.js';

/**
 * The normal start flow, shared by every path that starts playback: the
 * host's `start` when everyone is ready, the host's "start anyway"
 * (start-confirmation-answer), and a `ready-set` that empties the pending
 * negotiation. Each produces an identical start (Principle I), including
 * the `serverTimestamp` clients drift-correct against. Mutates state only;
 * the caller broadcasts.
 */
export function runStartFlow(store: SessionStore, code: string): void {
  store.updatePlayback(code, { status: 'running', serverTimestamp: Date.now() });
  // datamodel.md: the lobby cursor is null and Spotlight resets to false once playback starts.
  store.update(code, { lobbyCursorTick: null, spotlightMode: false });
}

/**
 * The full Stop transition, shared by the host's `stop`, the early-stop
 * point (playback-tick-report) and a song change (song-select): not
 * pause-in-place, but back to the start with status `stopped`, which sends
 * every client to the Lobby (ws-client.ts keys the view off this status).
 * Mutates state only; the caller broadcasts.
 */
export function runStopFlow(store: SessionStore, code: string): void {
  store.updatePlayback(code, { status: 'stopped', tickPosition: 0, serverTimestamp: Date.now() });
}

/**
 * Resolves an open start negotiation (infrastructure.md Start Negotiation):
 * sends `host-start-resolved { started }` to each participant that was
 * counted and messaged, and clears the pending record. A no-op if nothing
 * is pending.
 */
export function resolvePendingStart(ctx: HandlerContext, session: Session, started: boolean): void {
  const pending = ctx.sessionStore.getPendingStart(session.code);
  if (!pending) return;
  ctx.sessionStore.clearPendingStart(session.code);
  for (const participantId of pending) {
    ctx.connections.sendToParticipant(session.code, participantId, { type: 'host-start-resolved', started });
  }
}
