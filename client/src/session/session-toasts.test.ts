import { describe, expect, it } from 'vitest';
import type { CatalogSong, Participant, Session } from '@sync-tab-scroll/shared';
import { createSessionToaster, type ToastContext } from './session-toasts';
import type { BarTickMap } from '../playback/bar-tick';

function participant(id: string, over: Partial<Participant> = {}): Participant {
  return { id, displayName: id[0].toUpperCase() + id.slice(1), role: 'member', connectionStatus: 'connected', selectedPart: 0, readiness: 'loaded', joinedAt: 0, userId: null, ...over };
}

function session(over: Partial<Session> = {}): Session {
  return {
    code: 'ABCD',
    selectedSong: 'creep',
    availableParts: [{ instrumentName: 'Guitar', trackIndex: 0 }],
    participants: [participant('host', { role: 'host' }), participant('bob'), participant('carol'), participant('dave')],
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

const songs: CatalogSong[] = [
  { id: 'creep', catalogueId: 'default', name: 'Creep', artist: 'Radiohead', gpFilePath: '/a.gp', parts: [], lyricsLrc: null, lyricsTrackIndex: null, lyricsLineIndex: null, lyricLineBreaks: [], recordingPath: null, syncPoints: null },
  { id: 'karma', catalogueId: 'default', name: 'Karma Police', artist: 'Radiohead', gpFilePath: '/b.gp', parts: [], lyricsLrc: null, lyricsTrackIndex: null, lyricsLineIndex: null, lyricLineBreaks: [], recordingPath: null, syncPoints: null },
];

// Four bars of 960 ticks each.
const bars: BarTickMap = { plays: [1, 2, 3, 4].map((bar) => ({ bar, start: (bar - 1) * 960, end: bar * 960 })) };

function setup(selfId = 'carol', over: Partial<ToastContext> = {}) {
  const pushed: { message: string; key?: string }[] = [];
  let now = 0;
  const toaster = createSessionToaster((message, opts) => pushed.push({ message, key: opts?.key }), () => now);
  const ctx: ToastContext = { selfId, catalog: songs, bars: null, view: 'lobby', ...over };
  return {
    pushed,
    advance: (ms: number) => (now += ms),
    update: (s: Session | undefined, c: Partial<ToastContext> = {}) => toaster.update(s, { ...ctx, ...c }),
  };
}

function withReadiness(s: Session, ready: Record<string, Participant['readiness']>): Session {
  return { ...s, participants: s.participants.map((p) => (p.id in ready ? { ...p, readiness: ready[p.id] } : p)) };
}

describe('session toasts (ui.md States, Lobby toasts)', () => {
  it('stays quiet for the first snapshot after joining', () => {
    const t = setup();
    t.update(session());
    expect(t.pushed).toEqual([]);
  });

  it("toasts another participant's ready, keyed so it replaces", () => {
    const t = setup();
    const s = session();
    t.update(s);
    t.update(withReadiness(s, { bob: 'ready' }));
    expect(t.pushed).toEqual([{ message: 'Bob is ready', key: 'readiness' }]);
  });

  it('toasts an un-ready too', () => {
    const t = setup();
    const s = withReadiness(session(), { bob: 'ready' });
    t.update(s);
    t.update(withReadiness(s, { bob: 'loaded' }));
    expect(t.pushed.map((p) => p.message)).toEqual(['Bob is no longer ready']);
  });

  it('never toasts your own ready back to you', () => {
    const t = setup('carol');
    const s = session();
    t.update(s);
    t.update(withReadiness(s, { carol: 'ready' }));
    expect(t.pushed).toEqual([]);
  });

  it('coalesces a burst of readies into one count', () => {
    const t = setup();
    let s = session();
    t.update(s);
    s = withReadiness(s, { bob: 'ready' });
    t.update(s);
    t.advance(500);
    s = withReadiness(s, { dave: 'ready' });
    t.update(s);
    expect(t.pushed.map((p) => p.message)).toEqual(['Bob is ready', '2 of 4 ready']);
    expect(new Set(t.pushed.map((p) => p.key))).toEqual(new Set(['readiness']));
  });

  it('goes back to a named toast once the burst is over', () => {
    const t = setup();
    let s = session();
    t.update(s);
    s = withReadiness(s, { bob: 'ready' });
    t.update(s);
    t.advance(5000);
    s = withReadiness(s, { dave: 'ready' });
    t.update(s);
    expect(t.pushed.map((p) => p.message)).toEqual(['Bob is ready', 'Dave is ready']);
  });

  it("says everyone's ready when someone else completes it", () => {
    const t = setup('carol');
    const s = withReadiness(session(), { host: 'ready', carol: 'ready', dave: 'ready' });
    t.update(s);
    t.update(withReadiness(s, { bob: 'ready' }));
    expect(t.pushed.map((p) => p.message)).toEqual(["Everyone's ready"]);
  });

  it("says everyone's ready when the only one not ready has dropped off (F004)", () => {
    const t = setup('carol');
    let s = withReadiness(session(), { host: 'ready', carol: 'ready' });
    s = { ...s, participants: s.participants.map((p) => (p.id === 'dave' ? { ...p, connectionStatus: 'disconnected' as const } : p)) };
    t.update(s);
    t.update(withReadiness(s, { bob: 'ready' }));
    expect(t.pushed.map((p) => p.message)).toEqual(["Everyone's ready"]);
  });

  it('ignores readiness outside the Lobby', () => {
    const t = setup();
    const s = session();
    t.update(s, { view: 'playback' });
    t.update(withReadiness(s, { bob: 'ready' }), { view: 'playback' });
    expect(t.pushed).toEqual([]);
  });

  it('toasts joins and leaves of others, not yourself', () => {
    const t = setup('carol');
    const s = session();
    t.update(s);
    t.update({ ...s, participants: [...s.participants, participant('erin')] });
    t.update(s);
    expect(t.pushed).toEqual([
      { message: 'Erin joined', key: 'roster' },
      { message: 'Erin left', key: 'roster' },
    ]);
  });

  it('tells non-hosts which song the host picked, without readiness noise from the part reset', () => {
    const t = setup('carol');
    const s = withReadiness(session(), { bob: 'ready' });
    t.update(s);
    t.update({ ...s, selectedSong: 'karma', participants: s.participants.map((p) => ({ ...p, selectedPart: null, readiness: 'no-part' })) });
    expect(t.pushed).toEqual([{ message: 'Host picked Karma Police', key: 'song' }]);
  });

  it('does not tell the host about their own song pick', () => {
    const t = setup('host');
    const s = session();
    t.update(s);
    t.update({ ...s, selectedSong: 'karma' });
    expect(t.pushed).toEqual([]);
  });

  it('starts over for a different session', () => {
    const t = setup();
    t.update(session());
    t.update(session({ code: 'WXYZ', participants: [participant('host', { role: 'host' }), participant('carol'), participant('zed')] }));
    expect(t.pushed).toEqual([]);
  });

  describe('shared settings changed by the host', () => {
    it('names the bar of an early stop when the song is loaded here', () => {
      const t = setup('carol', { bars });
      const s = session();
      t.update(s);
      t.update({ ...s, earlyStopTick: 3 * 960 });
      expect(t.pushed).toEqual([{ message: 'Host set the early stop to bar 3', key: 'setting:early-stop' }]);
    });

    it('falls back to plain wording without a bar map', () => {
      const t = setup('carol');
      const s = session();
      t.update(s);
      t.update({ ...s, earlyStopTick: 3 * 960 });
      t.update({ ...s, earlyStopTick: null });
      expect(t.pushed.map((p) => p.message)).toEqual(['Host set an early stop point', 'Host cleared the early stop']);
    });

    it('covers the start marker, lobby cursor, Spotlight, bars per row, count-in and audio source', () => {
      const t = setup('carol', { bars });
      const s = session();
      t.update(s);
      let next = { ...s, startMarkerBar: 2 };
      t.update(next);
      next = { ...next, lobbyCursorTick: 960 };
      t.update(next);
      next = { ...next, spotlightMode: true };
      t.update(next);
      next = { ...next, hostBarsPerRow: { barsPerRow: 4 } };
      t.update(next);
      next = { ...next, hostBarsPerRow: { barsPerRow: 5 } };
      t.update(next);
      next = { ...next, hostBarsPerRow: { barsPerRow: null } };
      t.update(next);
      next = { ...next, hostBarsPerRow: null };
      t.update(next);
      next = { ...next, countInEnabled: true };
      t.update(next);
      next = { ...next, playbackSource: 'recording' };
      t.update(next);
      expect(t.pushed.map((p) => p.message)).toEqual([
        'Host set the start marker to bar 2',
        'Host moved the lobby cursor to bar 2',
        'Host turned Spotlight on',
        "Everyone now follows the host's bars per row (4)",
        'Host set everyone to 5 bars per row',
        "Host set everyone's bars per row to Auto",
        'Host gave everyone their own bars per row back',
        'Host turned the count-in on',
        'Host switched to the recording',
      ]);
    });

    it('says nothing when a host change turns Everyone follows me off', () => {
      const t = setup('carol');
      const s = session({ hostBarsPerRow: { barsPerRow: 4 } });
      t.update(s);
      t.update({ ...s, hostId: 'bob', hostBarsPerRow: null, participants: s.participants.map((p) => ({ ...p, role: p.id === 'bob' ? 'host' : 'member' })) });
      expect(t.pushed).toEqual([]);
    });

    it('shows nothing to the host who made the change', () => {
      const t = setup('host', { bars });
      const s = session();
      t.update(s);
      t.update({ ...s, earlyStopTick: 960, countInEnabled: true });
      expect(t.pushed).toEqual([]);
    });

    it('stays quiet about side effects of a song pick or of starting playback', () => {
      const t = setup('carol', { bars });
      const s = session({ lobbyCursorTick: 960, spotlightMode: true });
      t.update(s);
      // A song pick can set the start marker from the song's default.
      t.update({ ...s, selectedSong: 'karma', startMarkerBar: 3 });
      t.pushed.length = 0;
      // Start resets the lobby cursor and Spotlight.
      const running = { ...s, selectedSong: 'karma', startMarkerBar: 3, lobbyCursorTick: null, spotlightMode: false, playbackState: { ...s.playbackState, status: 'running' as const } };
      t.update(running, { view: 'playback' });
      expect(t.pushed).toEqual([]);
    });
  });
});
