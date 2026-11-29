import type { WebSocket } from 'ws';
import type { ClientMessage } from '@sync-tab-scroll/shared';
import { broadcastSessionState } from '../session/session-broadcast.js';
import type { HandlerContext } from '../context.js';
import { withHostSession } from './with-session.js';

/** Host points at a position in the score pre-playback (ui.md "lobby cursor") — visible to all participants via the same broadcast mechanism as PlaybackState. */
export function handleLobbyCursorSet(ctx: HandlerContext, socket: WebSocket, message: Extract<ClientMessage, { type: 'lobby-cursor-set' }>): void {
  withHostSession(ctx, socket, 'Only the host can set the lobby cursor', (session) => {
    ctx.sessionStore.update(session.code, { lobbyCursorTick: message.tickPosition });
    broadcastSessionState(ctx, session);
  });
}
