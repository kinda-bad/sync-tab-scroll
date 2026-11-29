import type { WebSocket } from 'ws';
import type { ClientMessage } from '@sync-tab-scroll/shared';
import { broadcastSessionState } from '../session/session-broadcast.js';
import type { HandlerContext } from '../context.js';
import { withHostSession } from './with-session.js';
import { resolvePendingStart, runStartFlow, runStopFlow } from '../session/playback-flow.js';

export function handlePlaybackControl(ctx: HandlerContext, socket: WebSocket, message: Extract<ClientMessage, { type: 'playback-control' }>): void {
  withHostSession(ctx, socket, 'Only the host can control playback', (session, conn) => {
    switch (message.action) {
      case 'start': {
        // Start negotiation (infrastructure.md Start Negotiation): the host
        // is exempt from the count — starting IS their confirmation, so a
        // merely-`loaded` host is flipped to `ready` here. Only CONNECTED
        // not-ready participants count; a disconnected one can't answer and
        // never blocks the start.
        const host = session.participants.find((p) => p.id === conn.participantId);
        if (host && host.readiness === 'loaded') ctx.sessionStore.updateParticipant(session.code, host.id, { readiness: 'ready' });
        const notReady = session.participants.filter((p) => p.id !== session.hostId && p.connectionStatus === 'connected' && p.readiness !== 'ready');
        if (notReady.length > 0) {
          // Hold the start and open (or replace — recount + re-message) the
          // one pending negotiation for this session.
          ctx.sessionStore.setPendingStart(session.code, notReady.map((p) => p.id));
          ctx.connections.send(socket, { type: 'start-confirmation-needed', notReadyCount: notReady.length });
          for (const p of notReady) {
            ctx.connections.sendToParticipant(session.code, p.id, { type: 'host-start-pending' });
          }
          // Broadcast so the host's `loaded → ready` flip (above) is visible;
          // playback state itself is untouched while the start is held.
          broadcastSessionState(ctx, session);
          return;
        }
        // Everyone connected is ready: a stale negotiation (participants
        // readied during the window, host pressed Start again instead of
        // answering) resolves started:true so their modals dismiss.
        resolvePendingStart(ctx, session, true);
        runStartFlow(ctx.sessionStore, session.code);
        break;
      }
      case 'resume':
        ctx.sessionStore.updatePlayback(session.code, { status: 'running' });
        break;
      case 'pause':
        ctx.sessionStore.updatePlayback(session.code, { status: 'paused' });
        break;
      case 'stop':
        runStopFlow(ctx.sessionStore, session.code);
        break;
      case 'seek':
        if (message.tickPosition !== undefined) ctx.sessionStore.updatePlayback(session.code, { tickPosition: message.tickPosition });
        break;
    }
    // Every action stamps the moment its state took effect, so clients
    // drift-correct against it.
    ctx.sessionStore.updatePlayback(session.code, { serverTimestamp: Date.now() });

    broadcastSessionState(ctx, session);
  });
}
