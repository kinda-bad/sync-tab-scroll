import type * as http from 'node:http';
import { WebSocketServer } from 'ws';
import type { HandlerContext } from './context.js';
import { dispatch } from './dispatch.js';
import { handleDisconnect } from './session/disconnect.js';
import { isOriginAllowed } from './auth/origin.js';
import { resolveUserIdFromCookie } from './auth/session.js';

/**
 * The WebSocket side of the shared `http.Server` (infrastructure.md Session &
 * Real-Time Sync, OAuth flow "WebSocket upgrade hardening"): validates and
 * completes the upgrade, turns each frame into a `dispatch` call, and hands a
 * closed socket to `handleDisconnect`.
 */
export function attachWsGateway(httpServer: http.Server, ctx: HandlerContext, publicBaseUrl: string): void {
  // `noServer` mode so the upgrade is validated by hand: the Origin allowlist
  // (§13 S3) rejects a disallowed origin BEFORE any cookie is read — cookies
  // ride the WS handshake cross-site, so SameSite is not the sole CSRF defense.
  const wss = new WebSocketServer({ noServer: true });
  httpServer.on('upgrade', (req, socket, head) => {
    if (!isOriginAllowed(req.headers.origin, publicBaseUrl)) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    // After the Origin check, resolve the cookie → userId (fail-soft to null,
    // §13 S7) BEFORE completing the handshake, then stamp it so the
    // session-create/join handler's attach carries the identity (T011). This is
    // the single cookie → AuthSession → userId resolution seam.
    void resolveUserIdFromCookie(ctx.accountStore, req.headers.cookie).then((userId) => {
      wss.handleUpgrade(req, socket, head, (ws) => {
        ctx.connections.stampUserId(ws, userId);
        wss.emit('connection', ws, req);
      });
    });
  });

  wss.on('connection', (socket) => {
    socket.on('message', (data) => {
      // Unchecked until dispatch runs the ClientMessage guard (constitution IX).
      let message: unknown;
      try {
        message = JSON.parse(data.toString());
      } catch {
        ctx.connections.send(socket, { type: 'error', message: 'Malformed message' });
        return;
      }
      dispatch(ctx, socket, message);
    });

    socket.on('close', () => {
      const conn = ctx.connections.detach(socket);
      if (!conn) return;
      // Let remaining participants see the disconnect immediately (stale
      // connectivity info otherwise persisted until some other broadcast
      // happened to fire), clear a pending host request if it was theirs,
      // and start the host-succession grace period if they were the host
      // (infrastructure.md Host Succession/Host Transfer) — detach() above
      // already removed this socket from the registry, so the broadcast
      // only reaches those still connected.
      handleDisconnect(ctx, conn.sessionCode, conn.participantId);
    });
  });
}
