import { beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import type { Session } from '@sync-tab-scroll/shared';
import { clientStore, initialClientState } from './store';
import { playbackProgress } from '../playback/playback-progress';
import {
  answerStartConfirmation,
  dismissHostStartPending,
  dismissStartConfirmation,
  pausePlayback,
  resumePlayback,
  sendReady,
  startPlayback,
  stopPlayback,
} from './session-actions';

let sent: unknown[];

function session(): Session {
  return {
    code: 'ABCD',
    selectedSong: 'creep',
    availableParts: [],
    participants: [],
    hostId: 'h',
    playbackState: { status: 'stopped', tickPosition: 0, bpm: 120, serverTimestamp: 0 },
    countInEnabled: false,
    playbackSource: 'synth',
    lobbyCursorTick: null,
    spotlightMode: false,
    pendingHostRequest: null,
    unlockedCatalogueIds: [],
    hostBarsPerRow: null,
    earlyStopTick: null,
    startMarkerBar: null,
  };
}

beforeEach(() => {
  sent = [];
  clientStore.set({ ...initialClientState(), view: 'lobby', session: session(), selfParticipantId: 'h', wsClient: { send: (m) => void sent.push(m), close: vi.fn() } });
});

describe('session actions (the Bar and start-negotiation sends)', () => {
  it('sends each transport action', () => {
    startPlayback();
    pausePlayback();
    resumePlayback();
    expect(sent).toEqual([
      { type: 'playback-control', action: 'start' },
      { type: 'playback-control', action: 'pause' },
      { type: 'playback-control', action: 'resume' },
    ]);
  });

  it('stop also resets the hazard strip progress', () => {
    playbackProgress.set(0.5);
    stopPlayback();
    expect(sent).toEqual([{ type: 'playback-control', action: 'stop' }]);
    expect(get(playbackProgress)).toBe(0);
  });

  it('sends ready-set', () => {
    sendReady(true);
    sendReady(false);
    expect(sent).toEqual([
      { type: 'ready-set', ready: true },
      { type: 'ready-set', ready: false },
    ]);
  });

  it("answers the host's start confirmation and closes its modal", () => {
    clientStore.update((s) => ({ ...s, startConfirmationOpen: true }));
    answerStartConfirmation(false);
    expect(sent).toEqual([{ type: 'start-confirmation-answer', proceed: false }]);
    expect(get(clientStore).startConfirmationOpen).toBe(false);
  });

  it('dismissing a start-negotiation modal sends nothing', () => {
    clientStore.update((s) => ({ ...s, startConfirmationOpen: true, hostStartPendingOpen: true }));
    dismissStartConfirmation();
    dismissHostStartPending();
    expect(sent).toEqual([]);
    expect(get(clientStore).startConfirmationOpen).toBe(false);
    expect(get(clientStore).hostStartPendingOpen).toBe(false);
  });

  it('does nothing without a connection', () => {
    clientStore.update((s) => ({ ...s, wsClient: null }));
    expect(() => startPlayback()).not.toThrow();
  });
});
