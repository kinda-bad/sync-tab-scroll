import type { WebSocket } from 'ws';
import type { ClientMessage } from '@sync-tab-scroll/shared';
import { broadcastSessionState } from '../session/session-broadcast.js';
import type { HandlerContext } from '../context.js';
import { withHostSession } from './with-session.js';
import { runStopFlow } from '../session/playback-flow.js';

/** Host-only periodic self-report of its real, live-advancing tickPosition (infrastructure.md Session & Real-Time Sync) — the server can't compute this itself since it never parses the GP file, so the host's client is the functional authority; the server just stores and relays what it's told. */
export function handlePlaybackTickReport(ctx: HandlerContext, socket: WebSocket, message: Extract<ClientMessage, { type: 'playback-tick-report' }>): void {
  withHostSession(ctx, socket, 'Only the host can report tick position', (session) => {
    ctx.sessionStore.updatePlayback(session.code, { tickPosition: message.tickPosition });

    // Host early-stop point (host-set-early-stop-point-for): once the
    // host-reported tick passes the threshold, auto-trigger the same Stop
    // transition the host's 'stop' uses (runStopFlow).
    if (session.earlyStopTick !== null && session.playbackState.status === 'running' && session.playbackState.tickPosition >= session.earlyStopTick) {
      runStopFlow(ctx.sessionStore, session.code);
    } else {
      ctx.sessionStore.updatePlayback(session.code, { serverTimestamp: Date.now() });
    }
    broadcastSessionState(ctx, session);
  });
}
