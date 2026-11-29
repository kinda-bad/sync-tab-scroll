import type { WebSocket } from 'ws';
import type { ClientMessage } from '@sync-tab-scroll/shared';
import { broadcastSessionState } from '../session/session-broadcast.js';
import type { HandlerContext } from '../context.js';
import { withHostSession } from './with-session.js';

/** Host-only toggle for the session's pre-playback count-in (ui.md, datamodel.md Session.countInEnabled). */
export function handleCountInSet(ctx: HandlerContext, socket: WebSocket, message: Extract<ClientMessage, { type: 'count-in-set' }>): void {
  withHostSession(ctx, socket, 'Only the host can control count-in', (session) => {
    ctx.sessionStore.update(session.code, { countInEnabled: message.enabled });
    broadcastSessionState(ctx, session);
  });
}
