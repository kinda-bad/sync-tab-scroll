import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionStore, isValidJoinCodeFormat } from './session-store.js';

// T006: join-code field format audit (infrastructure.md/ui.md) — grounded in
// the actual generated format (4 chars, A-Z minus I/O, 2-9 minus 0/1),
// case-insensitive since lookup is case-insensitive (SessionStore.get).
describe('isValidJoinCodeFormat', () => {
  it('accepts a well-formed 4-char code from the generated alphabet', () => {
    expect(isValidJoinCodeFormat('AB2X')).toBe(true);
  });

  it('accepts lowercase input (entry is case-insensitive)', () => {
    expect(isValidJoinCodeFormat('ab2x')).toBe(true);
  });

  it('rejects a code with the wrong length', () => {
    expect(isValidJoinCodeFormat('AB2')).toBe(false);
    expect(isValidJoinCodeFormat('AB2XY')).toBe(false);
  });

  it('rejects visually-ambiguous characters excluded from the alphabet (I, O, 0, 1)', () => {
    expect(isValidJoinCodeFormat('ABIO')).toBe(false);
    expect(isValidJoinCodeFormat('AB01')).toBe(false);
  });

  it('rejects non-alphanumeric characters', () => {
    expect(isValidJoinCodeFormat('AB2!')).toBe(false);
  });
});

describe('SessionStore.create', () => {
  it('returns a Session with a 4-character code from the documented charset and all defaults', () => {
    const store = new SessionStore();
    const session = store.create('host-1');

    expect(session.code).toHaveLength(4);
    expect(session.code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/);
    expect(session.hostId).toBe('host-1');
    expect(session.selectedSong).toBeNull();
    expect(session.availableParts).toEqual([]);
    expect(session.participants).toEqual([]);
    expect(session.countInEnabled).toBe(false);
    expect(session.lobbyCursorTick).toBeNull();
    expect(session.spotlightMode).toBe(false);
    expect(session.pendingHostRequest).toBeNull();
    expect(session.playbackState).toMatchObject({ status: 'stopped', tickPosition: 0, bpm: 120 });
  });

  it('never produces two sessions with the same code', () => {
    const store = new SessionStore();
    const codes = new Set<string>();
    for (let i = 0; i < 50; i++) codes.add(store.create(`host-${i}`).code);
    expect(codes.size).toBe(50);
  });
});

describe('SessionStore.get case-insensitivity', () => {
  it('finds a session regardless of the lookup code\'s case', () => {
    const store = new SessionStore();
    const session = store.create('host-1');

    expect(store.get(session.code.toLowerCase())).toBe(session);
    expect(store.get(session.code.toUpperCase())).toBe(session);
    // Mixed case, e.g. a code like "AB12" typed as "aB12".
    const mixed = session.code
      .split('')
      .map((c, i) => (i % 2 === 0 ? c.toLowerCase() : c.toUpperCase()))
      .join('');
    expect(store.get(mixed)).toBe(session);
  });
});

describe('SessionStore grace-period timers', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('markPossiblyEmpty schedules destruction only when no participants are connected', () => {
    const store = new SessionStore(120_000, 30_000);
    const session = store.create('host-1');
    session.participants.push({ id: 'host-1', displayName: 'Host', role: 'host', connectionStatus: 'disconnected', selectedPart: null, readiness: 'no-part', joinedAt: 0 , userId: null});

    store.markPossiblyEmpty(session.code);
    vi.advanceTimersByTime(30_000);

    expect(store.get(session.code)).toBeUndefined();
  });

  it('markPossiblyEmpty does not schedule destruction when a participant is connected', () => {
    const store = new SessionStore(120_000, 30_000);
    const session = store.create('host-1');
    session.participants.push({ id: 'host-1', displayName: 'Host', role: 'host', connectionStatus: 'connected', selectedPart: null, readiness: 'no-part', joinedAt: 0 , userId: null});

    store.markPossiblyEmpty(session.code);
    vi.advanceTimersByTime(30_000);

    expect(store.get(session.code)).toBeDefined();
  });

  it('an empty session survives well past 30s and 4h by default (12h TTL)', () => {
    const store = new SessionStore();
    const session = store.create('host-1');
    session.participants.push({ id: 'host-1', displayName: 'Host', role: 'host', connectionStatus: 'disconnected', selectedPart: null, readiness: 'no-part', joinedAt: 0 , userId: null});

    store.markPossiblyEmpty(session.code);
    vi.advanceTimersByTime(30_000);
    expect(store.get(session.code)).toBeDefined();
    vi.advanceTimersByTime(4 * 60 * 60 * 1000);
    expect(store.get(session.code)).toBeDefined();
    // Past the 12h default the session is destroyed.
    vi.advanceTimersByTime(8 * 60 * 60 * 1000);
    expect(store.get(session.code)).toBeUndefined();
  });

  it('destroys an empty session only after the constructor-injected TTL', () => {
    const store = new SessionStore(120_000, 5_000);
    const session = store.create('host-1');
    session.participants.push({ id: 'host-1', displayName: 'Host', role: 'host', connectionStatus: 'disconnected', selectedPart: null, readiness: 'no-part', joinedAt: 0 , userId: null});

    store.markPossiblyEmpty(session.code);
    vi.advanceTimersByTime(4_999);
    expect(store.get(session.code)).toBeDefined();
    vi.advanceTimersByTime(1);
    expect(store.get(session.code)).toBeUndefined();
  });

  it('markActive cancels a pending destruction timer', () => {
    const store = new SessionStore(120_000, 30_000);
    const session = store.create('host-1');
    session.participants.push({ id: 'host-1', displayName: 'Host', role: 'host', connectionStatus: 'disconnected', selectedPart: null, readiness: 'no-part', joinedAt: 0 , userId: null});

    store.markPossiblyEmpty(session.code);
    store.markActive(session.code);
    vi.advanceTimersByTime(30_000);

    expect(store.get(session.code)).toBeDefined();
  });
});

describe('SessionStore host-reassignment timers', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('scheduleHostReassignment is a no-op if already pending', () => {
    const store = new SessionStore(1000);
    const session = store.create('host-1');
    let calls = 0;

    store.scheduleHostReassignment(session.code, () => calls++);
    store.scheduleHostReassignment(session.code, () => calls++);

    vi.advanceTimersByTime(1000);

    expect(calls).toBe(1);
  });

  it('cancelHostReassignment clears a pending timer so its callback never fires', () => {
    const store = new SessionStore(1000);
    const session = store.create('host-1');
    let fired = false;

    store.scheduleHostReassignment(session.code, () => {
      fired = true;
    });
    store.cancelHostReassignment(session.code);

    vi.advanceTimersByTime(1000);

    expect(fired).toBe(false);
  });
});

// F013: every SessionStore method keys by the normalized (uppercase) code, so
// a caller holding a differently-cased code reaches the same session state.
describe('SessionStore code normalization', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** A session whose code has at least one letter, so lowercasing it changes it. */
  function createWithLetter(store: SessionStore) {
    let session = store.create('host');
    while (session.code === session.code.toLowerCase()) session = store.create('host');
    return session;
  }

  it('markPossiblyEmpty and markActive accept any case', () => {
    const store = new SessionStore(1000, 1000);
    const session = createWithLetter(store);

    store.markPossiblyEmpty(session.code.toLowerCase());
    vi.advanceTimersByTime(1001);
    expect(store.get(session.code)).toBeUndefined();

    const kept = createWithLetter(store);
    store.markPossiblyEmpty(kept.code);
    store.markActive(kept.code.toLowerCase());
    vi.advanceTimersByTime(1001);
    expect(store.get(kept.code)).toBe(kept);
  });

  it('scheduleHostReassignment and cancelHostReassignment accept any case', () => {
    const store = new SessionStore(1000, 1000);
    const session = createWithLetter(store);
    const onExpired = vi.fn();

    store.scheduleHostReassignment(session.code.toLowerCase(), onExpired);
    store.scheduleHostReassignment(session.code, onExpired); // same timer: a no-op
    store.cancelHostReassignment(session.code);
    vi.advanceTimersByTime(1001);

    expect(onExpired).not.toHaveBeenCalled();
  });
});

// F013: SessionStore is the one write path for session state; these are its
// named mutators. Each looks the session up by code in any case and is a
// no-op for a session that no longer exists.
describe('SessionStore mutators', () => {
  const participant = (id: string) => ({
    id,
    displayName: id,
    role: 'member' as const,
    connectionStatus: 'connected' as const,
    selectedPart: null,
    readiness: 'no-part' as const,
    joinedAt: 0,
    userId: null,
  });

  it('update() merges top-level fields, whatever case the code is in', () => {
    const store = new SessionStore();
    const session = store.create('host-1');

    store.update(session.code.toLowerCase(), { spotlightMode: true, earlyStopTick: 960 });

    expect(store.get(session.code)).toMatchObject({ spotlightMode: true, earlyStopTick: 960, hostId: 'host-1' });
  });

  it('updatePlayback() merges into playbackState', () => {
    const store = new SessionStore();
    const session = store.create('host-1');

    store.updatePlayback(session.code, { status: 'running', serverTimestamp: 42 });

    expect(store.get(session.code)!.playbackState).toEqual({ status: 'running', tickPosition: 0, bpm: 120, serverTimestamp: 42 });
  });

  it('adds, updates and removes participants', () => {
    const store = new SessionStore();
    const { code } = store.create('host-1');

    store.addParticipant(code, participant('a'));
    store.addParticipant(code, participant('b'));
    store.updateParticipant(code, 'a', { readiness: 'ready' });
    store.updateParticipant(code, 'missing', { readiness: 'ready' }); // no-op
    store.removeParticipant(code, 'b');

    expect(store.get(code)!.participants).toEqual([{ ...participant('a'), readiness: 'ready' }]);
  });

  it('updateParticipants() applies one patch to every participant', () => {
    const store = new SessionStore();
    const { code } = store.create('host-1');
    store.addParticipant(code, { ...participant('a'), selectedPart: 0, readiness: 'ready' });
    store.addParticipant(code, { ...participant('b'), selectedPart: 'lyrics', readiness: 'loaded' });

    store.updateParticipants(code, { selectedPart: null, readiness: 'no-part' });

    expect(store.get(code)!.participants.map((p) => [p.selectedPart, p.readiness])).toEqual([
      [null, 'no-part'],
      [null, 'no-part'],
    ]);
  });

  it('unlockCatalogues() adds only new ids, returns them, and records key unlocks in the sticky slice', () => {
    const store = new SessionStore();
    const { code } = store.create('host-1');

    expect(store.unlockCatalogues(code, ['a', 'b'], { viaKey: true })).toEqual(['a', 'b']);
    expect(store.unlockCatalogues(code, ['b', 'c'], { viaKey: false })).toEqual(['c']);
    expect(store.unlockCatalogues(code, ['a'], { viaKey: true })).toEqual([]);

    expect(store.get(code)!.unlockedCatalogueIds).toEqual(['a', 'b', 'c']);
    expect(store.keyUnlockedIds(code)).toEqual(['a', 'b']);
  });

  it('setUnlockedCatalogues() replaces the unlocked set', () => {
    const store = new SessionStore();
    const { code } = store.create('host-1');
    store.unlockCatalogues(code, ['a', 'b'], { viaKey: false });

    store.setUnlockedCatalogues(code, ['b']);

    expect(store.get(code)!.unlockedCatalogueIds).toEqual(['b']);
  });

  it('every mutator is a no-op for an unknown session', () => {
    const store = new SessionStore();
    expect(() => {
      store.update('ZZZZ', { spotlightMode: true });
      store.updatePlayback('ZZZZ', { status: 'running' });
      store.addParticipant('ZZZZ', participant('a'));
      store.updateParticipant('ZZZZ', 'a', { readiness: 'ready' });
      store.updateParticipants('ZZZZ', { readiness: 'ready' });
      store.removeParticipant('ZZZZ', 'a');
      store.setUnlockedCatalogues('ZZZZ', ['a']);
    }).not.toThrow();
    expect(store.unlockCatalogues('ZZZZ', ['a'], { viaKey: true })).toEqual([]);
    expect(store.get('ZZZZ')).toBeUndefined();
  });
});
