import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CatalogSong, Participant, Session } from '@sync-tab-scroll/shared';
import { clientStore, initialClientState } from '../session/store';
import { bindPlaybackEngine, type EngineBindingDeps, type EngineElements } from './engine-binding';

function fakeStorage() {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
}
(globalThis as unknown as { localStorage: unknown }).localStorage = fakeStorage();

const song: CatalogSong = {
  id: 'creep',
  catalogueId: 'default',
  name: 'Creep',
  artist: 'Radiohead',
  gpFilePath: '/creep.gp',
  parts: [{ instrumentName: 'Guitar', trackIndex: 0 }, { instrumentName: 'Bass', trackIndex: 1 }],
  lyricsLrc: null,
  lyricsTrackIndex: 0,
  lyricsLineIndex: 0,
  lyricLineBreaks: null,
  recordingPath: null,
  syncPoints: null,
};

function participant(selectedPart: Participant['selectedPart']): Participant {
  return { id: 'me', displayName: 'Me', role: 'host', connectionStatus: 'connected', selectedPart, readiness: 'no-part', joinedAt: 0, userId: null };
}

function session(over: Partial<Session> = {}, part: Participant['selectedPart'] = null): Session {
  return {
    code: 'ABCD',
    selectedSong: 'creep',
    availableParts: song.parts,
    participants: [participant(part)],
    hostId: 'me',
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

const wsClient = { send: vi.fn(), close: vi.fn() };
const els = {
  tabContainer: {},
  overlayContainer: {},
  fullLyricsEl: {},
  tabScrollEl: {},
  engineContainersEl: { scrollIntoView: vi.fn() },
} as unknown as EngineElements;

function fakeDeps(): EngineBindingDeps & { [K in keyof EngineBindingDeps]: ReturnType<typeof vi.fn> } {
  return {
    ensurePlaybackEngine: vi.fn(),
    dropEngineIfSongChanged: vi.fn(),
    setEngineBarsPerRow: vi.fn(),
    setEngineEarlyStop: vi.fn(),
    renderNowVisible: vi.fn(),
    afterRender: vi.fn((fn: () => void) => fn()),
    lockLandscape: vi.fn(),
  } as never;
}

function setSession(s: Session, view: 'lobby' | 'playback' = 'lobby') {
  clientStore.set({ ...initialClientState(), view, session: s, selfParticipantId: 'me', catalog: [song], wsClient });
}

beforeEach(() => {
  clientStore.set(initialClientState());
});

describe('bindPlaybackEngine', () => {
  it('builds the engine once a part is picked, with the part, source and layout', () => {
    const deps = fakeDeps();
    const dispose = bindPlaybackEngine(els, deps);
    setSession(session());
    expect(deps.ensurePlaybackEngine).not.toHaveBeenCalled();

    setSession(session({}, 1));
    expect(deps.ensurePlaybackEngine).toHaveBeenLastCalledWith(
      { tabContainer: els.tabContainer, overlayContainer: els.overlayContainer, fullLyricsEl: els.fullLyricsEl, tabScrollEl: els.tabScrollEl },
      wsClient,
      song,
      1,
      false,
      'synth',
      null,
      false,
    );
    // The first time the part shows, one explicit render (alphaTab skips a render while hidden).
    expect(deps.renderNowVisible).toHaveBeenCalledTimes(1);
    dispose();
  });

  it("uses the song's lyrics track for the Lyrics part, and the host's bars per row while everyone follows", () => {
    const deps = fakeDeps();
    const dispose = bindPlaybackEngine(els, deps);
    setSession(session({ hostBarsPerRow: { barsPerRow: 5 } }, 'lyrics'));
    const call = deps.ensurePlaybackEngine.mock.calls.at(-1)!;
    expect(call[3]).toBe(0);
    expect(call[4]).toBe(true);
    expect(call[6]).toBe(5);
    expect(deps.setEngineBarsPerRow).toHaveBeenLastCalledWith(5);
    dispose();
  });

  it('drops an engine holding another song as soon as the song changes, and passes the early-stop point on', () => {
    const deps = fakeDeps();
    const dispose = bindPlaybackEngine(els, deps);
    setSession(session({ selectedSong: 'other', earlyStopTick: 7680 }));
    expect(deps.dropEngineIfSongChanged).toHaveBeenLastCalledWith('other');
    expect(deps.setEngineEarlyStop).toHaveBeenLastCalledWith(7680);
    dispose();
  });

  it('stops reacting once disposed (Principle X)', () => {
    const deps = fakeDeps();
    const dispose = bindPlaybackEngine(els, deps);
    dispose();
    setSession(session({}, 1));
    expect(deps.ensurePlaybackEngine).not.toHaveBeenCalled();
    expect(deps.setEngineEarlyStop).not.toHaveBeenCalledWith(expect.anything());
  });
});
