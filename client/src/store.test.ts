import { describe, expect, it } from 'vitest';
import { get } from 'svelte/store';
import { clientStore, initialClientState, resetToLanding } from './store';
import { playbackProgress } from './playback-progress';

describe('clientStore', () => {
  it('defaults connectionStatus to connecting', () => {
    expect(get(clientStore).connectionStatus).toBe('connecting');
  });

  it('starts at the initial client state', () => {
    expect(get(clientStore)).toEqual(initialClientState());
  });
});

describe('initialClientState', () => {
  it('is the Landing view with no session', () => {
    expect(initialClientState()).toEqual({
      view: 'landing',
      session: null,
      selfParticipantId: null,
      catalog: [],
      catalogues: [],
      wsClient: null,
      engineReady: false,
      startConfirmationOpen: false,
      hostStartPendingOpen: false,
      connectionStatus: 'connecting',
    });
  });

  it('returns a fresh object each call, so no caller shares its arrays', () => {
    const a = initialClientState();
    const b = initialClientState();
    expect(a).not.toBe(b);
    expect(a.catalog).not.toBe(b.catalog);
  });
});

describe('resetToLanding', () => {
  it('puts the store back to its initial state and the progress back to 0', () => {
    clientStore.set({ ...initialClientState(), view: 'playback', selfParticipantId: 'p1', engineReady: true, connectionStatus: 'connected' });
    playbackProgress.set(0.7);
    resetToLanding();
    expect(get(clientStore)).toEqual(initialClientState());
    expect(get(playbackProgress)).toBe(0);
  });
});
