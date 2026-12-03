import { describe, expect, it } from 'vitest';
import { get } from 'svelte/store';
import type { CatalogSong, Session } from '@sync-tab-scroll/shared';
import { clientStore, initialClientState, isHost, isRunning, partNames, resetToLanding, selectedSong, selfParticipant } from './store';
import { playbackPosition } from '../playback/playback-position';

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
  it('puts the store back to its initial state and the playback position back to 0', () => {
    clientStore.set({ ...initialClientState(), view: 'playback', selfParticipantId: 'p1', engineReady: true, connectionStatus: 'connected' });
    playbackPosition.set(1920);
    resetToLanding();
    expect(get(clientStore)).toEqual(initialClientState());
    expect(get(playbackPosition)).toBe(0);
  });
});

describe('derived session values', () => {
  const song = { id: 'song-1', title: 'Song' } as unknown as CatalogSong;
  function session(over: Partial<Session> = {}): Session {
    return {
      code: 'ABCD',
      selectedSong: 'song-1',
      availableParts: [
        { instrumentName: 'Guitar', trackIndex: 0 },
        { instrumentName: 'Guitar', trackIndex: 1 },
      ],
      participants: [
        { id: 'host-1', displayName: 'Host', role: 'host', connectionStatus: 'connected', selectedPart: 0, readiness: 'ready', joinedAt: 0, userId: null },
        { id: 'p1', displayName: 'Member', role: 'member', connectionStatus: 'connected', selectedPart: 1, readiness: 'ready', joinedAt: 1, userId: null },
      ],
      hostId: 'host-1',
      playbackState: { status: 'running', tickPosition: 0, bpm: 120, serverTimestamp: 0 },
      ...over,
    } as Session;
  }

  it('are empty with no session', () => {
    clientStore.set(initialClientState());
    expect(get(selfParticipant)).toBeUndefined();
    expect(get(isHost)).toBe(false);
    expect(get(selectedSong)).toBeUndefined();
    expect(get(partNames)).toEqual([]);
    expect(get(isRunning)).toBe(false);
  });

  it("follow the session for this participant", () => {
    clientStore.set({ ...initialClientState(), session: session(), selfParticipantId: 'p1', catalog: [song] });
    expect(get(selfParticipant)?.id).toBe('p1');
    expect(get(isHost)).toBe(false);
    expect(get(selectedSong)).toBe(song);
    expect(get(partNames)).toEqual([
      { instrument: 'Guitar 1', detail: null },
      { instrument: 'Guitar 2', detail: null },
    ]);
    expect(get(isRunning)).toBe(true);
  });

  it('isHost is true for the host, isRunning false once paused', () => {
    clientStore.set({
      ...initialClientState(),
      session: session({ playbackState: { status: 'paused', tickPosition: 0, bpm: 120, serverTimestamp: 0 } }),
      selfParticipantId: 'host-1',
    });
    expect(get(isHost)).toBe(true);
    expect(get(isRunning)).toBe(false);
    expect(get(selectedSong)).toBeUndefined(); // not in this catalog
  });
});
