import type { WebSocket } from 'ws';
import type { ClientMessage } from '@sync-tab-scroll/shared';
import { broadcastSessionState } from '../session/session-broadcast.js';
import type { HandlerContext } from '../context.js';
import { withHostSession } from './with-session.js';
import { transferHost } from '../session/host-succession.js';
import { rederiveHostMembershipUnlocks } from '../session/membership-unlock.js';

export function handleHostDelegate(ctx: HandlerContext, socket: WebSocket, message: Extract<ClientMessage, { type: 'host-delegate' }>): void {
  withHostSession(ctx, socket, 'Only the host can delegate host privileges', (session, conn) => {
    if (message.targetParticipantId === conn.participantId) {
      ctx.connections.send(socket, { type: 'error', message: 'You are already the host' });
      return;
    }

    const target = session.participants.find((p) => p.id === message.targetParticipantId);
    if (!target || target.connectionStatus !== 'connected') {
      ctx.connections.send(socket, { type: 'error', message: 'Participant not found or not connected' });
      return;
    }

    transferHost(ctx.sessionStore, session.code, target.id);
    if (session.pendingHostRequest === target.id) ctx.sessionStore.update(session.code, { pendingHostRequest: null });

    broadcastSessionState(ctx, session);

    // Host changed → re-derive the membership-unlock slice from the new host's
    // memberships (§13 S4); key-typed unlocks persist. No-op with no DB.
    void rederiveHostMembershipUnlocks(ctx, session.code);
  });
}
