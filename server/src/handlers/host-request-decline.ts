import type { WebSocket } from 'ws';
import type { ClientMessage } from '@sync-tab-scroll/shared';
import { broadcastSessionState } from '../session/session-broadcast.js';
import type { HandlerContext } from '../context.js';
import { withHostSession } from './with-session.js';

export function handleHostRequestDecline(ctx: HandlerContext, socket: WebSocket, _message: Extract<ClientMessage, { type: 'host-request-decline' }>): void {
  withHostSession(ctx, socket, 'Only the host can decline a host request', (session) => {
    if (session.pendingHostRequest === null) {
      ctx.connections.send(socket, { type: 'error', message: 'No host request is pending' });
      return;
    }

    ctx.sessionStore.update(session.code, { pendingHostRequest: null });
    broadcastSessionState(ctx, session);
  });
}
