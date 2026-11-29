import { describe, expect, it } from 'vitest';
import type { WebSocket } from 'ws';
import { NullAccountStore } from './accounts/null-store.js';
import { ConnectionRegistry } from './connections.js';
import { dispatch } from './dispatch.js';
import type { HandlerContext } from './handlers/context.js';
import { SessionStore } from './session-store.js';

function setup() {
  const ctx: HandlerContext = { sessionStore: new SessionStore(), connections: new ConnectionRegistry(), accountStore: new NullAccountStore(), catalog: { catalogues: [], songs: [] } };
  const socket = { send: () => {} } as unknown as WebSocket;
  const sent: unknown[] = [];
  ctx.connections.send = (_socket, message) => {
    sent.push(message);
  };
  return { ctx, socket, sent };
}

// F006 / constitution IX: dispatch is the WS trust boundary.
describe('dispatch', () => {
  it('routes a well-formed message to its handler', () => {
    const { ctx, socket, sent } = setup();
    dispatch(ctx, socket, { type: 'session-create', displayName: 'Alice' });
    expect(ctx.sessionStore.all()).toHaveLength(1);
    expect(sent[0]).toMatchObject({ type: 'session-state' });
  });

  it.each([
    ['an unknown type', { type: 'nope' }],
    ['a missing field', { type: 'session-create' }],
    ['a wrong field type', { type: 'session-create', displayName: 42 }],
    ['a non-object', 'session-create'],
  ])('answers %s with an error and never reaches a handler', (_label, raw) => {
    const { ctx, socket, sent } = setup();
    dispatch(ctx, socket, raw);
    expect(sent).toEqual([{ type: 'error', message: 'Malformed message' }]);
    expect(ctx.sessionStore.all()).toHaveLength(0);
  });

  it('stops a malformed setter before it can store a raw value', () => {
    const { ctx, socket } = setup();
    dispatch(ctx, socket, { type: 'session-create', displayName: 'Host' });
    const session = ctx.sessionStore.all()[0];
    dispatch(ctx, socket, { type: 'count-in-set', enabled: '<img src=x>' });
    expect(session.countInEnabled).toBe(false);
  });
});
