import { describe, expect, it } from 'vitest';
import type { Participant, Session } from '@sync-tab-scroll/shared';
import { lobbyStatus, readyCount } from './lobby-status';

function participant(id: string, over: Partial<Participant> = {}): Participant {
  return { id, displayName: id, role: 'member', connectionStatus: 'connected', selectedPart: 0, readiness: 'loaded', joinedAt: 0, userId: null, ...over };
}

function session(over: Partial<Session> = {}): Session {
  return {
    code: 'ABCD',
    selectedSong: 'creep',
    availableParts: [{ instrumentName: 'Guitar', trackIndex: 0 }],
    participants: [participant('host', { role: 'host', readiness: 'ready' }), participant('bob')],
    hostId: 'host',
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
    ...over,
  };
}

describe('lobbyStatus (the Bar status line, ui.md Lobby View)', () => {
  it('says connecting before a session exists', () => {
    expect(lobbyStatus(undefined, 'bob')).toBe('Connecting…');
  });

  it('asks the host to pick a song, and tells everyone else to wait', () => {
    expect(lobbyStatus(session({ selectedSong: null }), 'host')).toBe('Pick a song');
    expect(lobbyStatus(session({ selectedSong: null }), 'bob')).toBe('Waiting for a song');
  });

  it('asks for a part when this participant has none', () => {
    const s = session({ participants: [participant('host', { role: 'host' }), participant('bob', { selectedPart: null, readiness: 'no-part' })] });
    expect(lobbyStatus(s, 'bob')).toBe('Pick your part');
  });

  it('counts readiness once a part is picked', () => {
    expect(lobbyStatus(session(), 'bob')).toBe('1/2 ready');
  });

  it('says everyone is ready when they are', () => {
    const s = session({ participants: [participant('host', { role: 'host', readiness: 'ready' }), participant('bob', { readiness: 'ready' })] });
    expect(lobbyStatus(s, 'bob')).toBe('All ready');
  });

  it('leaves out people who have dropped off (F004)', () => {
    const s = session({
      participants: [
        participant('host', { role: 'host', readiness: 'ready' }),
        participant('bob', { readiness: 'ready' }),
        participant('cam', { connectionStatus: 'disconnected', readiness: 'no-part' }),
      ],
    });
    expect(readyCount(s)).toEqual({ ready: 2, total: 2 });
    expect(lobbyStatus(s, 'bob')).toBe('All ready');
  });
});
