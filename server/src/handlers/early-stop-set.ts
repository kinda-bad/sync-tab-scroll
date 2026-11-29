import type { WebSocket } from 'ws';
import type { ClientMessage } from '@sync-tab-scroll/shared';
import { broadcastSessionState } from '../session/session-broadcast.js';
import type { HandlerContext } from '../context.js';
import { withHostSession } from './with-session.js';

/** Host-only early-stop tick point (ui.md "Early stop point" control) — same pattern as spotlight-mode-set.ts. */
export function handleEarlyStopSet(ctx: HandlerContext, socket: WebSocket, message: Extract<ClientMessage, { type: 'early-stop-set' }>): void {
  withHostSession(ctx, socket, 'Only the host can set the early-stop point', (session) => {
    ctx.sessionStore.update(session.code, { earlyStopTick: message.tickPosition });
    broadcastSessionState(ctx, session);
  });
}
