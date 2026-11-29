import type { WebSocket } from 'ws';
import type { ClientMessage } from '@sync-tab-scroll/shared';
import { broadcastSessionState } from '../session/session-broadcast.js';
import type { HandlerContext } from '../context.js';
import { withSession } from './with-session.js';

export function handleRequestHost(ctx: HandlerContext, socket: WebSocket, _message: Extract<ClientMessage, { type: 'request-host' }>): void {
  withSession(ctx, socket, (session, conn) => {
    if (session.hostId === conn.participantId) {
      ctx.connections.send(socket, { type: 'error', message: 'You are already the host' });
      return;
    }

    if (session.pendingHostRequest !== null) {
      ctx.connections.send(socket, { type: 'error', message: 'A host request is already pending' });
      return;
    }

    ctx.sessionStore.update(session.code, { pendingHostRequest: conn.participantId });
    broadcastSessionState(ctx, session);
  });
}
