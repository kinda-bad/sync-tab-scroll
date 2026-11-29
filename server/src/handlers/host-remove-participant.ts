import type { WebSocket } from 'ws';
import type { ClientMessage } from '@sync-tab-scroll/shared';
import { broadcastSessionState } from '../session/session-broadcast.js';
import type { HandlerContext } from '../context.js';
import { withHostSession } from './with-session.js';

export function handleHostRemoveParticipant(ctx: HandlerContext, socket: WebSocket, message: Extract<ClientMessage, { type: 'host-remove-participant' }>): void {
  withHostSession(ctx, socket, 'Only the host can remove participants', (session) => {
    session.participants = session.participants.filter((p) => p.id !== message.participantId);
    broadcastSessionState(ctx, session);
  });
}
