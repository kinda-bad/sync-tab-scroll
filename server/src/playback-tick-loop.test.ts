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
    ctx.connections.broadcast = (code, build) => void sent.push({ code, message: build('p') });
    return { ctx, running, stopped, sent };
  }

  it('broadcasts session-state for each running session every interval, stamping serverTimestamp', () => {
    const { ctx, running, sent } = setup();
    const dispose = startPlaybackTickLoop(ctx, 1000);

    vi.advanceTimersByTime(1000);

    expect(sent).toHaveLength(1);
    expect(sent[0].code).toBe(running.code);
    expect(sent[0].message).toMatchObject({ type: 'session-state', selfParticipantId: 'p' });
    expect((sent[0].message as { session: Session }).session.playbackState.serverTimestamp).toBe(2_000);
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
