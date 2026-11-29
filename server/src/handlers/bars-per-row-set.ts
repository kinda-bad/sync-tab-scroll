import type { WebSocket } from 'ws';
import type { ClientMessage } from '@sync-tab-scroll/shared';
import type { HandlerContext } from '../context.js';

/**
 * The host's "Everyone follows my bars per row" toggle (ui.md Settings › View,
 * feedback-settings-playback-and-view-tabs-5d21 F004) — same host-only pattern
 * as spotlight-mode-set.ts. Carries the host's own choice while on (re-sent by
 * the host's client whenever that choice changes), or null to turn it off.
 */
export function handleBarsPerRowSet(ctx: HandlerContext, socket: WebSocket, message: Extract<ClientMessage, { type: 'bars-per-row-set' }>): void {
  const conn = ctx.connections.get(socket);
  if (!conn) return;
  const session = ctx.sessionStore.get(conn.sessionCode);
  if (!session) return;

  if (session.hostId !== conn.participantId) {
    ctx.connections.send(socket, { type: 'error', message: 'Only the host can set the bars-per-row layout' });
    return;
  }

  // Off (null), or on with Auto (null) or a whole number of bars.
  const value = message.hostBarsPerRow;
  const valid =
    value === null ||
    (typeof value === 'object' && (value.barsPerRow === null || (Number.isInteger(value.barsPerRow) && value.barsPerRow >= 1)));
  if (!valid) {
    ctx.connections.send(socket, { type: 'error', message: 'Bars per row must be Auto or a whole number of bars (1 or more)' });
    return;
  }

  session.hostBarsPerRow = value === null ? null : { barsPerRow: value.barsPerRow };
  ctx.connections.broadcast(session.code, (selfParticipantId) => ({ type: 'session-state', session, selfParticipantId }));
}
