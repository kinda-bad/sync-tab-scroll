import type { HandlerContext } from './context.js';
import { broadcastSessionState } from './session/session-broadcast.js';

/** How often a running session's `PlaybackState` is re-broadcast (infrastructure.md Session & Real-Time Sync). */
export const PLAYBACK_TICK_INTERVAL_MS = 1000;

/**
 * Starts the periodic `PlaybackState` broadcast for running sessions: each
 * client uses it to correct its own alphaTab instance's drift, rather than
 * being continuously driven by the server (infrastructure.md). Returns the
 * `dispose()` that stops it (constitution X).
 *
 * It relays the stored `tickPosition` with the `serverTimestamp` at which
 * it was authoritative (a host report, or a start, resume or seek),
 * unchanged. Clients project forward
 * by `Date.now() - serverTimestamp`, and the server has no tempo to advance
 * the tick itself, so restamping here would present a tick up to one
 * interval old as current and pull receivers backward.
 */
export function startPlaybackTickLoop(ctx: Pick<HandlerContext, 'sessionStore' | 'connections'>, intervalMs = PLAYBACK_TICK_INTERVAL_MS): () => void {
  const timer = setInterval(() => {
    for (const session of ctx.sessionStore.all()) {
      if (session.playbackState.status !== 'running') continue;
      broadcastSessionState(ctx, session);
    }
  }, intervalMs);
  return () => clearInterval(timer);
}
