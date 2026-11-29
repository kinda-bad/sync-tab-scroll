import type { Session } from '@sync-tab-scroll/shared';
import type { HandlerContext } from '../context.js';

/** Sends every connected participant of `session` its current `session-state`, each stamped with their own participant id. */
export function broadcastSessionState(ctx: Pick<HandlerContext, 'connections'>, session: Session): void {
  ctx.connections.broadcast(session.code, (selfParticipantId) => ({ type: 'session-state', session, selfParticipantId }));
}
