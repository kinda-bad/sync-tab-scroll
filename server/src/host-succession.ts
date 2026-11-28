import type { Session } from '@sync-tab-scroll/shared';
import type { HandlerContext } from './handlers/context.js';
import { rederiveHostMembershipUnlocks } from './membership-unlock.js';

/**
 * Moves host privileges to `toParticipantId`: the outgoing host (if any)
 * becomes a `'member'`, the target becomes `'host'`, and `Session.hostId`
 * is updated. This is the one shared implementation of that field swap —
 * used by `promoteNextHost` below and by the `host-delegate` handler
 * (infrastructure.md Host Transfer) — rather than each caller
 * reimplementing it independently (constitution Principle II).
 */
export function transferHost(session: Session, toParticipantId: string): void {
  const outgoingHost = session.participants.find((p) => p.id === session.hostId);
  const nextHost = session.participants.find((p) => p.id === toParticipantId);
  if (!nextHost) return;

  if (outgoingHost) outgoingHost.role = 'member';
  nextHost.role = 'host';
  session.hostId = nextHost.id;
  // "Everyone follows my bars per row" shares the outgoing host's own
  // layout, which the server doesn't know for the new host: turn it off
  // (feedback-settings-playback-and-view-tabs-5d21 F004).
  session.hostBarsPerRow = null;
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
  transferHost(session, nextHost.id);

  ctx.connections.broadcast(session.code, (selfParticipantId) => ({ type: 'session-state', session, selfParticipantId }));

  // Host changed → re-derive the membership-unlock slice from the NEW host's
  // memberships (§13 S4): a catalogue unlocked only by the departed host's
  // membership re-locks; key-typed unlocks persist. No-op with no DB.
  void rederiveHostMembershipUnlocks(ctx, session.code);
}
