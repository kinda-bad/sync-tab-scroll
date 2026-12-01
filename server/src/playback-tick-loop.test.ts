import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServerMessage, Session } from '@sync-tab-scroll/shared';
import { makeTestContext } from './test-context.js';
import { startPlaybackTickLoop } from './playback-tick-loop.js';

describe('startPlaybackTickLoop', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function setup() {
    const ctx = makeTestContext();
    const running = ctx.sessionStore.create('host-1');
    running.playbackState.status = 'running';
    const stopped = ctx.sessionStore.create('host-2');
    const sent: { code: string; message: ServerMessage }[] = [];
    // A snapshot per broadcast: the message holds the live session object.
    ctx.connections.broadcast = (code, build) => void sent.push({ code, message: structuredClone(build('p')) });
    return { ctx, running, stopped, sent };
  }

  function playbackOf(message: ServerMessage) {
    return (message as { session: Session }).session.playbackState;
  }

  it('broadcasts session-state for each running session every interval', () => {
    const { ctx, running, sent } = setup();
    const dispose = startPlaybackTickLoop(ctx, 1000);

    vi.advanceTimersByTime(1000);

    expect(sent).toHaveLength(1);
    expect(sent[0].code).toBe(running.code);
    expect(sent[0].message).toMatchObject({ type: 'session-state', selfParticipantId: 'p' });
    dispose();
  });

  it('re-broadcasts the host-reported tickPosition paired with the time it was reported, without restamping serverTimestamp', () => {
    // serverTimestamp means "when tickPosition was authoritative": clients
    // project forward by Date.now() - serverTimestamp (infrastructure.md
    // Session & Real-Time Sync). The server can't advance tickPosition (it
    // has no tempo), so restamping alone would present a tick up to one
    // interval old as current and pull receivers backward.
    const { ctx, running, sent } = setup();
    ctx.sessionStore.updatePlayback(running.code, { tickPosition: 960, serverTimestamp: 1_000 });
    const dispose = startPlaybackTickLoop(ctx, 1000);

    vi.advanceTimersByTime(2000);

    expect(sent).toHaveLength(2);
    for (const { message } of sent) expect(playbackOf(message)).toMatchObject({ tickPosition: 960, serverTimestamp: 1_000 });
    dispose();
  });

  it('dispose() stops the broadcasts (constitution X)', () => {
    const { ctx, sent } = setup();
    const dispose = startPlaybackTickLoop(ctx, 1000);
    vi.advanceTimersByTime(1000);
    expect(sent).toHaveLength(1);

    dispose();
    vi.advanceTimersByTime(5000);

    expect(sent).toHaveLength(1);
  });
});
