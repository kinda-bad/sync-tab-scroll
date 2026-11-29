import { describe, expect, it, vi } from 'vitest';
import { NullAccountStore } from '../accounts/null-store.js';
import * as crypto from 'node:crypto';
import type { WebSocket } from 'ws';
import type { CatalogSong, ServerMessage } from '@sync-tab-scroll/shared';
import type { HandlerContext } from '../context.js';
import type { LoadedCatalog } from '../song-catalog/catalog-loader.js';
import { handleCatalogueUnlock } from './catalogue-unlock.js';
import { makeTestContext } from '../test-context.js';

// F013: the unlock runs in the WS request path, so it must hash with async
// crypto.scrypt. This flag makes scryptSync throw while a test runs, so a
// sync hash fails the test (the module-level HASH below still uses it).
const syncScrypt = vi.hoisted(() => ({ blocked: false }));
vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:crypto')>();
  const scryptSync: typeof actual.scryptSync = (...args) => {
    if (syncScrypt.blocked) throw new Error('scryptSync blocks the event loop in the request path');
    return actual.scryptSync(...args);
  };
  return { ...actual, default: { ...actual, scryptSync }, scryptSync };
});

function fakeSocket(): WebSocket {
  return { send: () => {} } as unknown as WebSocket;
}

function fakeSong(id: string, catalogueId: string): CatalogSong {
  return {
    id,
    catalogueId,
    name: id,
    artist: 'Artist',
    gpFilePath: `/catalog/${id}/song.gp`,
    parts: [],
    lyricsLrc: null,
    lyricsTrackIndex: null,
    lyricsLineIndex: null,
    lyricLineBreaks: null,
    recordingPath: null,
    syncPoints: null,
  };
}

const KEY = 's3cr3t';
const SALT = crypto.randomBytes(16).toString('hex');
const HASH = crypto.scryptSync(KEY, SALT, 64).toString('hex');
/** The correct hash for KEY, truncated to 1 byte. */
const SHORT_HASH = crypto.scryptSync(KEY, SALT, 1).toString('hex');

function defaultCatalog(): LoadedCatalog {
  return {
    catalogues: [
      { id: 'default', name: 'default', public: true },
      { id: 'premium-pack', name: 'Premium Pack', public: false, salt: SALT, hash: HASH },
    ],
    songs: [fakeSong('creep', 'default'), fakeSong('bonus', 'premium-pack')],
  };
}

function makeCtx(catalog: LoadedCatalog = defaultCatalog()): HandlerContext {
  return makeTestContext({ catalog });
}

/** Sets up a session with a connected host and returns the ctx + host socket, capturing sent + broadcast messages. */
function withHostSession(catalog: LoadedCatalog = defaultCatalog()) {
  const ctx = makeCtx(catalog);
  const session = ctx.sessionStore.create('host-1');
  session.participants.push({ id: 'host-1', displayName: 'Host', role: 'host', connectionStatus: 'connected', selectedPart: null, readiness: 'no-part', joinedAt: 0 , userId: null});
  const hostSocket = fakeSocket();
  ctx.connections.attach(hostSocket, { sessionCode: session.code, participantId: 'host-1' });

  const sent: ServerMessage[] = [];
  ctx.connections.send = (_socket, message) => sent.push(message as ServerMessage);
  const broadcasts: ServerMessage[] = [];
  ctx.connections.broadcast = (_code, build) => broadcasts.push(build('host-1'));

  return { ctx, session, hostSocket, sent, broadcasts };
}

describe('catalogue-unlock', () => {
  it('hashes with async scrypt, never scryptSync', async () => {
    const { ctx, session, hostSocket } = withHostSession();
    syncScrypt.blocked = true;
    try {
      const pending = handleCatalogueUnlock(ctx, hostSocket, { type: 'catalogue-unlock', key: KEY });
      expect(pending).toBeInstanceOf(Promise);
      await pending;
    } finally {
      syncScrypt.blocked = false;
    }
    expect(session.unlockedCatalogueIds).toEqual(['premium-pack']);
  });

  it('unlocks once when the same key arrives twice before either hash finishes', async () => {
    const { ctx, session, hostSocket, broadcasts } = withHostSession();

    await Promise.all([
      handleCatalogueUnlock(ctx, hostSocket, { type: 'catalogue-unlock', key: KEY }),
      handleCatalogueUnlock(ctx, hostSocket, { type: 'catalogue-unlock', key: KEY }),
    ]);

    expect(session.unlockedCatalogueIds).toEqual(['premium-pack']);
    expect(broadcasts.map((m) => m.type)).toEqual(['session-state', 'catalog']);
  });

  // A hash that isn't hex decodes to zero bytes, and scrypt with length 0
  // gives zero bytes too, which timingSafeEqual calls equal: any key would
  // unlock a catalogue whose catalogue.json hash is corrupt.
  it.each([['not hex', 'zz'], ['odd-length hex', 'a']])('never unlocks a catalogue whose stored hash is %s', async (_label, hash) => {
    const catalog = defaultCatalog();
    const { ctx, session, hostSocket, sent } = withHostSession({
      ...catalog,
      catalogues: catalog.catalogues.map((c) => (c.id === 'premium-pack' ? { ...c, hash } : c)),
    });

    await handleCatalogueUnlock(ctx, hostSocket, { type: 'catalogue-unlock', key: 'anything' });

    expect(session.unlockedCatalogueIds).toEqual([]);
    expect(sent).toEqual([{ type: 'error', message: 'Incorrect activation key' }]);
  });

  // A truncated hash is guessable: a 1-byte hash matches about 1 key in 256.
  // Catalogues are created with a 64-byte hash, so nothing shorter verifies,
  // even when it is exactly the right prefix for the key.
  it('never unlocks a catalogue whose stored hash is shorter than 64 bytes', async () => {
    const catalog = defaultCatalog();
    const { ctx, session, hostSocket, sent } = withHostSession({
      ...catalog,
      catalogues: catalog.catalogues.map((c) => (c.id === 'premium-pack' ? { ...c, hash: SHORT_HASH } : c)),
    });

    await handleCatalogueUnlock(ctx, hostSocket, { type: 'catalogue-unlock', key: KEY });

    expect(session.unlockedCatalogueIds).toEqual([]);
    expect(sent).toEqual([{ type: 'error', message: 'Incorrect activation key' }]);
  });

  it('resolves the key against the locked catalogue and broadcasts session-state + catalog', async () => {
    const { ctx, session, hostSocket, sent, broadcasts } = withHostSession();

    // No catalogueId supplied — the server figures out which locked catalogue
    // the key belongs to.
    await handleCatalogueUnlock(ctx, hostSocket, { type: 'catalogue-unlock', key: KEY });

    // Only the matched private catalogue is unlocked; the public 'default'
    // catalogue is never added by a key unlock.
    expect(session.unlockedCatalogueIds).toEqual(['premium-pack']);
    expect(sent).toEqual([]);
    expect(broadcasts.map((m) => m.type)).toEqual(['session-state', 'catalog']);
    const catalogMsg = broadcasts.find((m) => m.type === 'catalog');
    expect(catalogMsg && catalogMsg.type === 'catalog' && catalogMsg.songs.map((s) => s.id).sort()).toEqual(['bonus', 'creep']);
  });

  it('rejects a wrong key with an error to the requester only, no broadcast, no state change', async () => {
    const { ctx, session, hostSocket, sent, broadcasts } = withHostSession();

    await handleCatalogueUnlock(ctx, hostSocket, { type: 'catalogue-unlock', key: 'wrong' });

    expect(session.unlockedCatalogueIds).toEqual([]);
    expect(broadcasts).toEqual([]);
    expect(sent).toHaveLength(1);
    expect(sent[0].type).toBe('error');
  });

  it('rejects a non-host sender with an error', async () => {
    const { ctx, session, sent, broadcasts } = withHostSession();
    session.participants.push({ id: 'member-1', displayName: 'Member', role: 'member', connectionStatus: 'connected', selectedPart: null, readiness: 'no-part', joinedAt: 1 , userId: null});
    const memberSocket = fakeSocket();
    ctx.connections.attach(memberSocket, { sessionCode: session.code, participantId: 'member-1' });

    await handleCatalogueUnlock(ctx, memberSocket, { type: 'catalogue-unlock', key: KEY });

    expect(session.unlockedCatalogueIds).toEqual([]);
    expect(broadcasts).toEqual([]);
    expect(sent).toEqual([{ type: 'error', message: 'Only the host can unlock a catalogue' }]);
  });

  it('errors and unlocks nothing when no locked catalogue exists (only public)', async () => {
    // Drop the only private catalogue: nothing is left for any key to match, so
    // even the "correct" key must fail — a key never unlocks a public catalogue.
    const catalog = defaultCatalog();
    const { ctx, session, hostSocket, sent, broadcasts } = withHostSession({ ...catalog, catalogues: catalog.catalogues.filter((c) => c.public) });

    await handleCatalogueUnlock(ctx, hostSocket, { type: 'catalogue-unlock', key: KEY });

    expect(session.unlockedCatalogueIds).toEqual([]);
    expect(broadcasts).toEqual([]);
    expect(sent).toHaveLength(1);
    expect(sent[0].type).toBe('error');
  });

  it('does not re-unlock an already-unlocked catalogue (matches nothing left, errors, no duplicate)', async () => {
    const { ctx, session, hostSocket, sent, broadcasts } = withHostSession();
    session.unlockedCatalogueIds.push('premium-pack');

    // premium-pack is the only locked catalogue and it is already unlocked, so
    // the key matches nothing still-locked — a terse error, and no duplicate id.
    await handleCatalogueUnlock(ctx, hostSocket, { type: 'catalogue-unlock', key: KEY });

    expect(session.unlockedCatalogueIds).toEqual(['premium-pack']);
    expect(broadcasts).toEqual([]);
    expect(sent).toHaveLength(1);
    expect(sent[0].type).toBe('error');
  });

  describe('one key shared by several locked catalogues', () => {
    /** Adds a second locked catalogue whose record carries the same salt/hash as premium-pack. */
    function withSharedKeyCatalogue() {
      const catalog = defaultCatalog();
      return withHostSession({
        catalogues: [...catalog.catalogues, { id: 'premium-pack-ii', name: 'Premium Pack II', public: false, salt: SALT, hash: HASH, epoch: 3 }],
        songs: [...catalog.songs, fakeSong('bonus-ii', 'premium-pack-ii')],
      });
    }

    it('unlocks every locked catalogue the key matches, with one broadcast pair', async () => {
      const { ctx, session, hostSocket, sent, broadcasts } = withSharedKeyCatalogue();

      await handleCatalogueUnlock(ctx, hostSocket, { type: 'catalogue-unlock', key: KEY });

      expect(session.unlockedCatalogueIds).toEqual(['premium-pack', 'premium-pack-ii']);
      expect(sent).toEqual([]);
      expect(broadcasts.map((m) => m.type)).toEqual(['session-state', 'catalog']);
      const catalogMsg = broadcasts.find((m) => m.type === 'catalog');
      expect(catalogMsg && catalogMsg.type === 'catalog' && catalogMsg.songs.map((s) => s.id).sort()).toEqual(['bonus', 'bonus-ii', 'creep']);
    });

    it('unlocks the still-locked one when another sharing the key is already unlocked', async () => {
      const { ctx, session, hostSocket, sent } = withSharedKeyCatalogue();
      session.unlockedCatalogueIds.push('premium-pack');

      await handleCatalogueUnlock(ctx, hostSocket, { type: 'catalogue-unlock', key: KEY });

      expect(session.unlockedCatalogueIds).toEqual(['premium-pack', 'premium-pack-ii']);
      expect(sent).toEqual([]);
    });

    it('persists a membership for each matched catalogue at its own epoch for a signed-in host', async () => {
      const h = withSharedKeyCatalogue();
      const upsert = vi.fn(async () => null);
      const store = new NullAccountStore();
      store.upsertMembership = upsert;
      h.ctx.accountStore = store;
      h.ctx.connections.stampUserId(h.hostSocket, 'user-1');
      h.ctx.connections.attach(h.hostSocket, { sessionCode: h.session.code, participantId: 'host-1' });

      await handleCatalogueUnlock(h.ctx, h.hostSocket, { type: 'catalogue-unlock', key: KEY });

      expect(upsert).toHaveBeenCalledTimes(2);
      expect(upsert).toHaveBeenCalledWith({ userId: 'user-1', catalogueId: 'premium-pack', grantedVia: 'key', keyEpoch: 1 });
      expect(upsert).toHaveBeenCalledWith({ userId: 'user-1', catalogueId: 'premium-pack-ii', grantedVia: 'key', keyEpoch: 3 });
    });
  });

  // T003: input-validation reject behavior (infrastructure.md Input
  // Validation, feedback-input-sanitization-hardening-7a9a F001) — a key
  // containing control/HTML chars is rejected with an error, not
  // sanitized/mutated and checked against the stored hash.
  it('T003: rejects a key containing control characters with an error and does not unlock', async () => {
    const { ctx, session, hostSocket, sent, broadcasts } = withHostSession();

    await handleCatalogueUnlock(ctx, hostSocket, { type: 'catalogue-unlock', key: `\x00${KEY}\x07` });

    expect(session.unlockedCatalogueIds).toEqual([]);
    expect(broadcasts).toEqual([]);
    expect(sent).toEqual([{ type: 'error', message: 'Activation key is invalid' }]);
  });

  describe('persisting the unlock for a logged-in host (T013)', () => {
    /** Installs a spyable enabled store and stamps a userId on the host connection. */
    function withSignedInHost(userId: string | null, upsert = vi.fn(async () => null)) {
      // Give the premium-pack catalogue a non-default current epoch (S5).
      const catalog = defaultCatalog();
      const h = withHostSession({ ...catalog, catalogues: catalog.catalogues.map((c) => (c.id === 'premium-pack' ? { ...c, epoch: 2 } : c)) });
      const store = new NullAccountStore();
      store.upsertMembership = upsert; // spy on the best-effort membership write
      h.ctx.accountStore = store;
      // Re-attach the host connection carrying the resolved userId (as the WS
      // upgrade would have stamped it — T011).
      h.ctx.connections.stampUserId(h.hostSocket, userId);
      h.ctx.connections.attach(h.hostSocket, { sessionCode: h.session.code, participantId: 'host-1' });
      return { ...h, upsert };
    }

    it('a signed-in host key-unlock persists a CatalogueMembership at the current epoch (S5, S8)', async () => {
      const { ctx, session, hostSocket, upsert } = withSignedInHost('user-1');

      await handleCatalogueUnlock(ctx, hostSocket, { type: 'catalogue-unlock', key: KEY });

      expect(session.unlockedCatalogueIds).toEqual(['premium-pack']);
      expect(upsert).toHaveBeenCalledTimes(1);
      expect(upsert).toHaveBeenCalledWith({ userId: 'user-1', catalogueId: 'premium-pack', grantedVia: 'key', keyEpoch: 2 });
    });

    it('an anonymous host key-unlock persists nothing (unchanged behavior)', async () => {
      const { ctx, session, hostSocket, upsert } = withSignedInHost(null);

      await handleCatalogueUnlock(ctx, hostSocket, { type: 'catalogue-unlock', key: KEY });

      expect(session.unlockedCatalogueIds).toEqual(['premium-pack']);
      expect(upsert).not.toHaveBeenCalled();
    });

    it('still unlocks the live session when the membership write fails (DB down, best-effort, S7)', async () => {
      const failing = vi.fn(async () => {
        throw new Error('DB down');
      });
      const { ctx, session, hostSocket, broadcasts } = withSignedInHost('user-1', failing);

      await expect(handleCatalogueUnlock(ctx, hostSocket, { type: 'catalogue-unlock', key: KEY })).resolves.toBeUndefined();

      expect(session.unlockedCatalogueIds).toEqual(['premium-pack']);
      expect(broadcasts.map((m) => m.type)).toEqual(['session-state', 'catalog']);
    });
  });
});
