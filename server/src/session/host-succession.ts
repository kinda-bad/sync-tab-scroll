import type { SessionStore } from './session-store.js';
import { broadcastSessionState } from './session-broadcast.js';
import type { HandlerContext } from '../context.js';
import { rederiveHostMembershipUnlocks } from './membership-unlock.js';

/**
 * Moves host privileges to `toParticipantId`: the outgoing host (if any)
 * becomes a `'member'`, the target becomes `'host'`, and `Session.hostId`
 * is updated. This is the one shared implementation of that field swap —
 * used by `promoteNextHost` below and by the `host-delegate` handler
 * (infrastructure.md Host Transfer) — rather than each caller
 * reimplementing it independently (constitution Principle II).
 */
export function transferHost(store: SessionStore, code: string, toParticipantId: string): void {
  const session = store.get(code);
  if (!session?.participants.some((p) => p.id === toParticipantId)) return;

  store.updateParticipant(code, session.hostId, { role: 'member' });
  store.updateParticipant(code, toParticipantId, { role: 'host' });
  // "Everyone follows my bars per row" shares the outgoing host's own
  // layout, which the server doesn't know for the new host: turn it off
  // (feedback-settings-playback-and-view-tabs-5d21 F004).
  store.update(code, { hostId: toParticipantId, hostBarsPerRow: null });
}

/**
 * Promotes the longest-tenured currently-connected participant (other than
 * the outgoing host) to host, once the host-succession grace period has
 * expired with no reconnect (infrastructure.md Host Succession). A no-op
 * if the session is gone, the host already reconnected, or nobody else is
 * connected to promote.
 */
export function promoteNextHost(ctx: HandlerContext, code: string): void {
  const session = ctx.sessionStore.get(code);
  if (!session) return;

  const host = session.participants.find((p) => p.id === session.hostId);
  if (host?.connectionStatus === 'connected') return;

  const candidates = session.participants.filter((p) => p.connectionStatus === 'connected' && p.id !== session.hostId);
  if (candidates.length === 0) return;

  const nextHost = candidates.reduce((longest, p) => (p.joinedAt < longest.joinedAt ? p : longest));
  transferHost(ctx.sessionStore, session.code, nextHost.id);

  broadcastSessionState(ctx, session);

  // Host changed → re-derive the membership-unlock slice from the NEW host's
  // memberships (§13 S4): a catalogue unlocked only by the departed host's
  // membership re-locks; key-typed unlocks persist. No-op with no DB.
  void rederiveHostMembershipUnlocks(ctx, session.code);
}
