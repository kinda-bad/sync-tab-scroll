import type { WebSocket } from 'ws';
import type { ClientMessage } from '@sync-tab-scroll/shared';
import { broadcastSessionState } from '../session/session-broadcast.js';
import type { HandlerContext } from '../context.js';
import { withSession } from './with-session.js';

export function handlePartSelect(ctx: HandlerContext, socket: WebSocket, message: Extract<ClientMessage, { type: 'part-select' }>): void {
  withSession(ctx, socket, (session, conn) => {
    const participant = session.participants.find((p) => p.id === conn.participantId);
    if (!participant) return;

    ctx.sessionStore.updateParticipant(session.code, participant.id, { selectedPart: message.part });
    broadcastSessionState(ctx, session);
  });
}
