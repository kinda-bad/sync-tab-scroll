import type { WebSocket } from 'ws';
import type { ClientMessage } from '@sync-tab-scroll/shared';
import { parseClientMessage } from './client-message-guard.js';
import type { HandlerContext } from './context.js';
import { handleSessionCreate } from './handlers/session-create.js';
import { handleSessionJoin } from './handlers/session-join.js';
import { handlePartSelect } from './handlers/part-select.js';
import { handleReadinessUpdate } from './handlers/readiness-update.js';
import { handleReadySet } from './handlers/ready-set.js';
import { handleStartConfirmationAnswer } from './handlers/start-confirmation-answer.js';
import { handleHostRemoveParticipant } from './handlers/host-remove-participant.js';
import { handlePlaybackControl } from './handlers/playback-control.js';
import { handleLobbyCursorSet } from './handlers/lobby-cursor-set.js';
import { handleSpotlightModeSet } from './handlers/spotlight-mode-set.js';
import { handleBarsPerRowSet } from './handlers/bars-per-row-set.js';
import { handleEarlyStopSet } from './handlers/early-stop-set.js';
import { handleStartMarkerSet } from './handlers/start-marker-set.js';
import { handleCountInSet } from './handlers/count-in-set.js';
import { handlePlaybackSourceSet } from './handlers/playback-source-set.js';
import { handleSongSelect } from './handlers/song-select.js';
import { handleCatalogueUnlock } from './handlers/catalogue-unlock.js';
import { handlePlaybackTickReport } from './handlers/playback-tick-report.js';
import { handleHostDelegate } from './handlers/host-delegate.js';
import { handleRequestHost } from './handlers/request-host.js';
import { handleHostRequestDecline } from './handlers/host-request-decline.js';

/**
 * Routes each incoming message to its own named handler (Principle IV) —
 * this switch only dispatches, it doesn't contain business logic itself.
 *
 * It is also the WS trust boundary (constitution IX, F006): `raw` is the
 * parsed but unchecked frame, and only a message that passes
 * `parseClientMessage` reaches a handler. Anything else gets an `error`.
 */
export function dispatch(ctx: HandlerContext, socket: WebSocket, raw: unknown): void {
  const message: ClientMessage | null = parseClientMessage(raw);
  if (!message) {
    ctx.connections.send(socket, { type: 'error', message: 'Malformed message' });
    return;
  }
  switch (message.type) {
    case 'session-create':
      return handleSessionCreate(ctx, socket, message);
    case 'session-join':
      return handleSessionJoin(ctx, socket, message);
    case 'part-select':
      return handlePartSelect(ctx, socket, message);
    case 'readiness-update':
      return handleReadinessUpdate(ctx, socket, message);
    case 'ready-set':
      return handleReadySet(ctx, socket, message);
    case 'start-confirmation-answer':
      return handleStartConfirmationAnswer(ctx, socket, message);
    case 'host-remove-participant':
      return handleHostRemoveParticipant(ctx, socket, message);
    case 'playback-control':
      return handlePlaybackControl(ctx, socket, message);
    case 'lobby-cursor-set':
      return handleLobbyCursorSet(ctx, socket, message);
    case 'spotlight-mode-set':
      return handleSpotlightModeSet(ctx, socket, message);
    case 'bars-per-row-set':
      return handleBarsPerRowSet(ctx, socket, message);
    case 'early-stop-set':
      return handleEarlyStopSet(ctx, socket, message);
    case 'start-marker-set':
      return handleStartMarkerSet(ctx, socket, message);
    case 'count-in-set':
      return handleCountInSet(ctx, socket, message);
    case 'playback-source-set':
      return handlePlaybackSourceSet(ctx, socket, message);
    case 'song-select':
      return handleSongSelect(ctx, socket, message);
    case 'catalogue-unlock':
      // Async (scrypt); the handler settles every error itself.
      void handleCatalogueUnlock(ctx, socket, message);
      return;
    case 'playback-tick-report':
      return handlePlaybackTickReport(ctx, socket, message);
    case 'host-delegate':
      return handleHostDelegate(ctx, socket, message);
    case 'request-host':
      return handleRequestHost(ctx, socket, message);
    case 'host-request-decline':
      return handleHostRequestDecline(ctx, socket, message);
    default: {
      // Compile-time exhaustiveness: a new ClientMessage type that has no
      // case above fails to typecheck here instead of being dropped.
      const unhandled: never = message;
      return unhandled;
    }
  }
}
