import type { WebSocket } from 'ws';
import type { ClientMessage } from '@sync-tab-scroll/shared';
import { broadcastSessionState } from '../session/session-broadcast.js';
import type { HandlerContext } from '../context.js';
import { withHostSession } from './with-session.js';

/** Host-only toggle gating whether lobbyCursorTick force-follows every participant's view (ui.md "Spotlight mode"). */
export function handleSpotlightModeSet(ctx: HandlerContext, socket: WebSocket, message: Extract<ClientMessage, { type: 'spotlight-mode-set' }>): void {
  withHostSession(ctx, socket, 'Only the host can set Spotlight mode', (session) => {
    ctx.sessionStore.update(session.code, { spotlightMode: message.enabled });
    broadcastSessionState(ctx, session);
  });
}
