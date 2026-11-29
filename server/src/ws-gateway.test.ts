import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ServerMessage } from '@sync-tab-scroll/shared';
import type { HandlerContext } from './context.js';
import { makeTestContext } from './test-context.js';
import { attachWsGateway } from './ws-gateway.js';

describe('attachWsGateway', () => {
  let server: http.Server;
  let ctx: HandlerContext;
  let port: number;
  const open: WebSocket[] = [];

  beforeEach(async () => {
    ctx = makeTestContext();
    server = http.createServer((_req, res) => res.writeHead(404).end());
    attachWsGateway(server, ctx, 'https://app.example');
    // Bind the address the client dials. A wildcard (::) bind can share its
    // port with an IPv4-only listener (e.g. a Docker-published test
    // container), and then 127.0.0.1 reaches that listener instead.
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  });

  afterEach(async () => {
    for (const ws of open) ws.terminate();
    open.length = 0;
    await new Promise<void>((r) => server.close(() => r()));
  });

  function connect(origin = 'https://app.example'): Promise<{ ws: WebSocket; next: () => Promise<ServerMessage> }> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}`, { origin });
      open.push(ws);
      const queue: ServerMessage[] = [];
      const waiters: ((m: ServerMessage) => void)[] = [];
      ws.on('message', (data) => {
        const message = JSON.parse(data.toString()) as ServerMessage;
        const waiter = waiters.shift();
        if (waiter) waiter(message);
        else queue.push(message);
      });
      const next = () => new Promise<ServerMessage>((r) => (queue.length ? r(queue.shift()!) : waiters.push(r)));
      ws.on('open', () => resolve({ ws, next }));
      ws.on('error', reject);
      ws.on('unexpected-response', () => reject(new Error('rejected')));
    });
  }

  it('answers a frame that is not JSON with an error', async () => {
    const { ws, next } = await connect();
    ws.send('{not json');
    expect(await next()).toEqual({ type: 'error', message: 'Malformed message' });
  });

  it('dispatches a well-formed frame to its handler', async () => {
    const { ws, next } = await connect();
    ws.send(JSON.stringify({ type: 'session-create', displayName: 'Alice' }));
    expect(await next()).toMatchObject({ type: 'session-state' });
    expect(ctx.sessionStore.all()).toHaveLength(1);
  });

  it('marks the participant disconnected when the socket closes', async () => {
    const { ws, next } = await connect();
    ws.send(JSON.stringify({ type: 'session-create', displayName: 'Alice' }));
    await next();
    const [session] = ctx.sessionStore.all();

    ws.close();
    await new Promise<void>((resolve) => {
      const poll = () => (session.participants[0].connectionStatus === 'disconnected' ? resolve() : setTimeout(poll, 5));
      poll();
    });

    expect(session.participants[0].connectionStatus).toBe('disconnected');
  });

  it('refuses a foreign Origin before the handshake completes', async () => {
    await expect(connect('https://evil.example')).rejects.toThrow();
  });
});
