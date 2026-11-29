import { describe, expect, it } from 'vitest';
import { NullAccountStore } from '../accounts/null-store.js';
import type { WebSocket } from 'ws';
import type { ServerMessage } from '@sync-tab-scroll/shared';
import { SessionStore } from '../session/session-store.js';
import { ConnectionRegistry } from '../connections.js';
import type { HandlerContext } from '../context.js';
import { handleBarsPerRowSet } from './bars-per-row-set.js';

// The host's "Everyone follows my bars per row" toggle
// (feedback-settings-playback-and-view-tabs-5d21 F004): `bars-per-row-set`
// carries the host's own choice (`{ barsPerRow }`, null = Auto) while the
// toggle is on, or null to turn it off. Host-only, same pattern as
// spotlight-mode-set.ts.

function fakeSocket(): WebSocket {
  return { send: () => {} } as unknown as WebSocket;
}

function makeCtx() {
  return { sessionStore: new SessionStore(), connections: new ConnectionRegistry(), accountStore: new NullAccountStore(), catalog: { catalogues: [], songs: [] } } satisfies HandlerContext;
}

function hostSetup() {
  const ctx = makeCtx();
  const session = ctx.sessionStore.create('host-1');
  const hostSocket = fakeSocket();
  ctx.connections.attach(hostSocket, { sessionCode: session.code, participantId: 'host-1' });
  const broadcasts: ServerMessage[] = [];
  ctx.connections.broadcast = (_code, buildMessage) => {
    broadcasts.push(buildMessage('host-1'));
  };
  const sent: ServerMessage[] = [];
  ctx.connections.send = (_socket, message) => {
    sent.push(message);
  };
  return { ctx, session, hostSocket, broadcasts, sent };
}

describe('bars-per-row-set', () => {
  it('rejects a non-host and leaves hostBarsPerRow unchanged', () => {
    const ctx = makeCtx();
    const session = ctx.sessionStore.create('host-1');
    const memberSocket = fakeSocket();
    ctx.connections.attach(memberSocket, { sessionCode: session.code, participantId: 'member-1' });

    const sent: ServerMessage[] = [];
    ctx.connections.send = (_socket, message) => {
      sent.push(message);
    };

    handleBarsPerRowSet(ctx, memberSocket, { type: 'bars-per-row-set', hostBarsPerRow: { barsPerRow: 4 } });

    expect(session.hostBarsPerRow).toBeNull();
    expect(sent).toEqual([{ type: 'error', message: 'Only the host can set the bars-per-row layout' }]);
  });

  it("turns the toggle on with the host's value and broadcasts session-state", () => {
    const { ctx, session, hostSocket, broadcasts } = hostSetup();

    handleBarsPerRowSet(ctx, hostSocket, { type: 'bars-per-row-set', hostBarsPerRow: { barsPerRow: 4 } });

    expect(session.hostBarsPerRow).toEqual({ barsPerRow: 4 });
    expect(broadcasts).toHaveLength(1);
    expect(broadcasts[0]).toMatchObject({ type: 'session-state', session: { hostBarsPerRow: { barsPerRow: 4 } } });
  });

  it("can share a host's Auto (null) as the value everyone follows", () => {
    const { ctx, session, hostSocket } = hostSetup();

    handleBarsPerRowSet(ctx, hostSocket, { type: 'bars-per-row-set', hostBarsPerRow: { barsPerRow: null } });

    expect(session.hostBarsPerRow).toEqual({ barsPerRow: null });
  });

  it('turns the toggle off with null', () => {
    const { ctx, session, hostSocket } = hostSetup();
    session.hostBarsPerRow = { barsPerRow: 4 };

    handleBarsPerRowSet(ctx, hostSocket, { type: 'bars-per-row-set', hostBarsPerRow: null });

    expect(session.hostBarsPerRow).toBeNull();
  });

  it('rejects a value that is not a whole number of bars (1 or more)', () => {
    const { ctx, session, hostSocket, broadcasts, sent } = hostSetup();

    for (const barsPerRow of [0, -2, 2.5, Number.NaN]) {
      handleBarsPerRowSet(ctx, hostSocket, { type: 'bars-per-row-set', hostBarsPerRow: { barsPerRow } });
    }
    handleBarsPerRowSet(ctx, hostSocket, { type: 'bars-per-row-set', hostBarsPerRow: 4 as never });

    expect(session.hostBarsPerRow).toBeNull();
    expect(broadcasts).toHaveLength(0);
    expect(sent).toHaveLength(5);
    expect(sent[0]).toEqual({ type: 'error', message: 'Bars per row must be Auto or a whole number of bars (1 or more)' });
  });
});
