import type { WebSocket } from 'ws';
import type { Session } from '@sync-tab-scroll/shared';
import type { ConnectionInfo } from '../connections.js';
import type { HandlerContext } from '../context.js';

/**
 * Runs `fn` with the sender's connection and session. A socket that isn't
 * attached, or whose session is gone, is ignored silently: there is nobody
 * to answer.
 */
export function withSession(ctx: HandlerContext, socket: WebSocket, fn: (session: Session, conn: ConnectionInfo) => void): void {
  const conn = ctx.connections.get(socket);
  if (!conn) return;
  const session = ctx.sessionStore.get(conn.sessionCode);
  if (!session) return;
  fn(session, conn);
}

/**
 * {@link withSession} for a host-only message: a sender who isn't the
 * session's host gets `{ type: 'error', message: notHostError }` and `fn`
 * never runs.
 */
export function withHostSession(
  ctx: HandlerContext,
  socket: WebSocket,
  notHostError: string,
  fn: (session: Session, conn: ConnectionInfo) => void,
): void {
  withSession(ctx, socket, (session, conn) => {
    if (session.hostId !== conn.participantId) {
      ctx.connections.send(socket, { type: 'error', message: notHostError });
      return;
    }
    fn(session, conn);
  });
}
