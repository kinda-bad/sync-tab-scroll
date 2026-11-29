import { describe, expect, it, vi } from 'vitest';
import type { WebSocket } from 'ws';
import type { ServerMessage } from '@sync-tab-scroll/shared';
import { makeTestContext } from '../test-context.js';
import { withHostSession, withSession } from './with-session.js';

function setup() {
  const ctx = makeTestContext();
  const session = ctx.sessionStore.create('host-1');
  const hostSocket = { send: () => {} } as unknown as WebSocket;
  const memberSocket = { send: () => {} } as unknown as WebSocket;
  ctx.connections.attach(hostSocket, { sessionCode: session.code, participantId: 'host-1' });
  ctx.connections.attach(memberSocket, { sessionCode: session.code, participantId: 'member-1' });
  const sent: ServerMessage[] = [];
  ctx.connections.send = (_socket, message) => void sent.push(message);
  return { ctx, session, hostSocket, memberSocket, sent };
}

describe('withSession', () => {
  it("runs with the sender's session and connection", () => {
    const { ctx, session, memberSocket } = setup();
    const fn = vi.fn();

    withSession(ctx, memberSocket, fn);

    expect(fn).toHaveBeenCalledWith(session, expect.objectContaining({ sessionCode: session.code, participantId: 'member-1' }));
  });

  it('ignores an unattached socket, and one whose session is gone, without replying', () => {
    const { ctx, sent } = setup();
    const fn = vi.fn();
    const stranger = { send: () => {} } as unknown as WebSocket;
    const orphan = { send: () => {} } as unknown as WebSocket;
    ctx.connections.attach(orphan, { sessionCode: 'ZZZZ', participantId: 'p' });

    withSession(ctx, stranger, fn);
    withSession(ctx, orphan, fn);

    expect(fn).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
  });
});

describe('withHostSession', () => {
  it('runs for the host', () => {
    const { ctx, session, hostSocket, sent } = setup();
    const fn = vi.fn();

    withHostSession(ctx, hostSocket, 'Only the host can do that', fn);

    expect(fn).toHaveBeenCalledWith(session, expect.objectContaining({ participantId: 'host-1' }));
    expect(sent).toEqual([]);
  });

  it('answers a non-host with the given error and never runs', () => {
    const { ctx, memberSocket, sent } = setup();
    const fn = vi.fn();

    withHostSession(ctx, memberSocket, 'Only the host can do that', fn);

    expect(fn).not.toHaveBeenCalled();
    expect(sent).toEqual([{ type: 'error', message: 'Only the host can do that' }]);
  });
});
