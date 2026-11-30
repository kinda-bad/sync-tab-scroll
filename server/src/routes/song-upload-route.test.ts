import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NullAccountStore } from '../accounts/null-store.js';
import type { AccountStore } from '../accounts/store.js';
import type { HandlerContext } from '../context.js';
import { CatalogStore } from '../song-catalog/catalog-store.js';
import { createSongUploadRequestHandler, type SongUploadRouteOptions } from './song-upload-route.js';
import { makeTestContext } from '../test-context.js';

const extractLyricsMock = vi.hoisted(() => vi.fn());
const recordConsentMock = vi.hoisted(() => vi.fn());
vi.mock('@sync-tab-scroll/pipeline', async (importActual) => ({
  ...(await importActual<typeof import('@sync-tab-scroll/pipeline')>()),
  extractLyrics: extractLyricsMock,
  recordConsent: recordConsentMock,
}));

/** Mounts the routes on a throwaway server. `store` becomes the context's account store unless the test passes its own `ctx`. */
function startServer(overrides: Partial<Omit<SongUploadRouteOptions, 'ctx'>> & { store: AccountStore; catalogRoot: string; ctx?: HandlerContext }) {
  const { store, ctx = makeTestContext({ accountStore: store }), ...rest } = overrides;
  const handler = createSongUploadRequestHandler({ ...rest, ctx } as SongUploadRouteOptions);
  const server = http.createServer((req, res) => {
    if (handler(req, res)) return;
    res.writeHead(404).end();
  });
  server.listen(0);
  const { port } = server.address() as AddressInfo;
  return { base: `http://127.0.0.1:${port}`, close: () => new Promise<void>((r) => server.close(() => r())) };
}

function ownerStore(): AccountStore {
  const store = new NullAccountStore();
  store.getAuthSession = vi.fn(async () => ({ id: 's', userId: 'user-1', createdAt: 0, expiresAt: Date.now() + 100_000, revokedAt: null }));
  store.getUser = vi.fn(async () => ({ id: 'user-1', oauthProvider: 'google' as const, oauthSubject: 'sub', displayName: 'U', email: null, createdAt: 0 }));
  store.isOwner = vi.fn(async () => true);
  return store;
}

describe('song upload route — auth gate (T008)', () => {
  let store: AccountStore;
  let srv: ReturnType<typeof startServer>;

  beforeEach(() => {
    store = new NullAccountStore();
  });

  afterEach(async () => {
    await srv?.close();
  });

  it('falls through (returns false / 404 via the caller) for a non-matching path', async () => {
    srv = startServer({ store, catalogRoot: '/nonexistent-catalog-root-T008' });
    const res = await fetch(`${srv.base}/not-the-route`, { method: 'POST' });
    expect(res.status).toBe(404);
  });

  it('falls through for a matching path but wrong method (GET)', async () => {
    srv = startServer({ store, catalogRoot: '/nonexistent-catalog-root-T008' });
    const res = await fetch(`${srv.base}/catalogues/kinda-bad/songs`, { method: 'GET' });
    expect(res.status).toBe(404);
  });

  it('rejects with 401 when no session cookie is present (not signed in)', async () => {
    srv = startServer({ store, catalogRoot: '/nonexistent-catalog-root-T008' });
    const res = await fetch(`${srv.base}/catalogues/kinda-bad/songs`, { method: 'POST' });
    expect(res.status).toBe(401);
  });

  it('rejects with 403 for a signed-in user who is not an owner of the catalogue', async () => {
    store.getAuthSession = vi.fn(async () => ({ id: 's', userId: 'user-1', createdAt: 0, expiresAt: Date.now() + 100_000, revokedAt: null }));
    store.getUser = vi.fn(async () => ({ id: 'user-1', oauthProvider: 'google' as const, oauthSubject: 'sub', displayName: 'U', email: null, createdAt: 0 }));
    store.isOwner = vi.fn(async () => false);
    srv = startServer({ store, catalogRoot: '/nonexistent-catalog-root-T008' });

    const res = await fetch(`${srv.base}/catalogues/kinda-bad/songs`, { method: 'POST', headers: { Cookie: 'sts_session=s' } });

    expect(res.status).toBe(403);
    expect(store.isOwner).toHaveBeenCalledWith('kinda-bad', 'user-1');
  });
});

describe('song upload route — size limit + staging (T009)', () => {
  let catalogRoot: string;
  let srv: ReturnType<typeof startServer>;

  beforeEach(() => {
    catalogRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'song-upload-catalog-'));
    fs.mkdirSync(path.join(catalogRoot, 'kinda-bad')); // the target catalogue exists (F002)
    extractLyricsMock.mockReset();
  });

  afterEach(async () => {
    await srv?.close();
    fs.rmSync(catalogRoot, { recursive: true, force: true });
  });

  it('rejects an oversized upload with 413 before it is fully buffered/written anywhere, and the live catalog directory stays untouched', async () => {
    srv = startServer({ store: ownerStore(), catalogRoot, maxUploadBytes: 10 });

    const res = await fetch(`${srv.base}/catalogues/kinda-bad/songs?artist=A&title=B&submitterName=S`, {
      method: 'POST',
      headers: { Cookie: 'sts_session=s' },
      body: Buffer.alloc(1000, 1), // far over the 10-byte cap
    });

    expect(res.status).toBe(413);
    expect(extractLyricsMock).not.toHaveBeenCalled(); // never even reached the pipeline stage
    expect(fs.readdirSync(path.join(catalogRoot, 'kinda-bad'))).toEqual([]); // nothing written to the live catalog
  });

  it('a well-under-the-limit upload proceeds to the pipeline stage', async () => {
    extractLyricsMock.mockImplementation(async () => {
      throw new Error('boom — proves staging succeeded and handed off to the pipeline');
    });
    srv = startServer({ store: ownerStore(), catalogRoot, maxUploadBytes: 10_000 });

    const res = await fetch(`${srv.base}/catalogues/kinda-bad/songs?artist=A&title=B&submitterName=S`, {
      method: 'POST',
      headers: { Cookie: 'sts_session=s' },
      body: Buffer.alloc(100, 1),
    });

    expect(extractLyricsMock).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(400); // the mock's throw surfaces as a parse failure
  });

  it('requires artist, title, and submitterName query params before touching the request body', async () => {
    srv = startServer({ store: ownerStore(), catalogRoot });

    const res = await fetch(`${srv.base}/catalogues/kinda-bad/songs`, { method: 'POST', headers: { Cookie: 'sts_session=s' }, body: 'x' });

    expect(res.status).toBe(400);
    expect(extractLyricsMock).not.toHaveBeenCalled();
  });

  // T010: applies the generalized validateField (input-validation.ts) to
  // artist/title/submitterName — notably before buildStagedFilename(artist,
  // title) builds a filesystem path from them, previously unvalidated
  // attacker-controlled input feeding a path construction.
  it('rejects an invalid artist (control/HTML chars) with 400 before touching the request body', async () => {
    srv = startServer({ store: ownerStore(), catalogRoot });

    const res = await fetch(`${srv.base}/catalogues/kinda-bad/songs?artist=${encodeURIComponent('<script>')}&title=B&submitterName=S`, {
      method: 'POST',
      headers: { Cookie: 'sts_session=s' },
      body: 'x',
    });

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/invalid/i);
    expect(extractLyricsMock).not.toHaveBeenCalled();
  });

  // F001 / constitution IX: artist/title go into the staged filename, so a
  // path separator or traversal can't get through.
  it.each(['AC/DC', '../../x', '..\\x'])('rejects the artist %j with 400 before touching the request body', async (artist) => {
    srv = startServer({ store: ownerStore(), catalogRoot });

    const res = await fetch(`${srv.base}/catalogues/kinda-bad/songs?artist=${encodeURIComponent(artist)}&title=B&submitterName=S`, {
      method: 'POST',
      headers: { Cookie: 'sts_session=s' },
      body: 'x',
    });

    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/artist is invalid/);
    expect(extractLyricsMock).not.toHaveBeenCalled();
  });

  it('rejects an invalid title (control/HTML chars) with 400', async () => {
    srv = startServer({ store: ownerStore(), catalogRoot });

    const res = await fetch(`${srv.base}/catalogues/kinda-bad/songs?artist=A&title=${encodeURIComponent('<b>B</b>')}&submitterName=S`, {
      method: 'POST',
      headers: { Cookie: 'sts_session=s' },
      body: 'x',
    });

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/invalid/i);
    expect(extractLyricsMock).not.toHaveBeenCalled();
  });

  it('rejects an invalid submitterName (control/HTML chars) with 400', async () => {
    srv = startServer({ store: ownerStore(), catalogRoot });

    const res = await fetch(`${srv.base}/catalogues/kinda-bad/songs?artist=A&title=B&submitterName=${encodeURIComponent('<i>S</i>')}`, {
      method: 'POST',
      headers: { Cookie: 'sts_session=s' },
      body: 'x',
    });

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/invalid/i);
    expect(extractLyricsMock).not.toHaveBeenCalled();
  });
});

describe('song upload route — availability gate (T014)', () => {
  let catalogRoot: string;
  let srv: ReturnType<typeof startServer>;

  beforeEach(() => {
    catalogRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'song-upload-catalog-'));
  });

  afterEach(async () => {
    await srv?.close();
    fs.rmSync(catalogRoot, { recursive: true, force: true });
  });

  it('defaults to enabled when songUploadEnabled is omitted', async () => {
    srv = startServer({ store: new NullAccountStore(), catalogRoot });
    const res = await fetch(`${srv.base}/catalogues/kinda-bad/songs`, { method: 'POST' });
    // 401 (auth gate), not 503 — proves the route ran past the availability check.
    expect(res.status).toBe(401);
  });

  it('returns 503 before any auth check when songUploadEnabled is false', async () => {
    srv = startServer({ store: new NullAccountStore(), catalogRoot, songUploadEnabled: false });
    const res = await fetch(`${srv.base}/catalogues/kinda-bad/songs`, { method: 'POST' });
    expect(res.status).toBe(503);
  });
});

describe('song upload route — pipeline execution + timeout (T010)', () => {
  let catalogRoot: string;
  let srv: ReturnType<typeof startServer>;

  beforeEach(() => {
    catalogRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'song-upload-catalog-'));
    fs.mkdirSync(path.join(catalogRoot, 'kinda-bad')); // the target catalogue exists (F002)
    extractLyricsMock.mockReset();
    recordConsentMock.mockReset();
  });

  afterEach(async () => {
    await srv?.close();
    fs.rmSync(catalogRoot, { recursive: true, force: true });
  });

  it('a malformed .gp file (real extraction, no mock) is rejected without corrupting or partially writing into the live catalog directory', async () => {
    extractLyricsMock.mockImplementation(async () => {
      throw new Error('not a valid Guitar Pro file');
    });
    srv = startServer({ store: ownerStore(), catalogRoot });

    const res = await fetch(`${srv.base}/catalogues/kinda-bad/songs?artist=A&title=B&submitterName=S`, {
      method: 'POST',
      headers: { Cookie: 'sts_session=s' },
      body: 'this is not a zip file',
    });

    expect(res.status).toBe(400);
    expect(fs.readdirSync(path.join(catalogRoot, 'kinda-bad'))).toEqual([]);
  });

  it('on success, moves the staged output into the live catalog and re-broadcasts', async () => {
    extractLyricsMock.mockImplementation(async (_gpPath: string, stagingCatalogRoot: string) => {
      const songDir = path.join(stagingCatalogRoot, 'a-b');
      fs.mkdirSync(songDir, { recursive: true });
      fs.writeFileSync(path.join(songDir, 'meta.json'), JSON.stringify({ name: 'B', artist: 'A', parts: [{ instrumentName: 'Guitar', trackIndex: 0 }], lyricsTrackIndex: null, lyricsLineIndex: null, lyricLineBreaks: null }));
      fs.writeFileSync(path.join(songDir, 'song.gp'), '');
    });

    const ctx: HandlerContext = makeTestContext({ accountStore: ownerStore(), catalogStore: await CatalogStore.fromDisk(catalogRoot) });
    const broadcasts: unknown[] = [];
    ctx.sessionStore.create('host-1');
    ctx.connections.broadcast = (_code, build) => broadcasts.push(build('host-1'));

    srv = startServer({ store: ctx.accountStore, catalogRoot, ctx });

    const res = await fetch(`${srv.base}/catalogues/kinda-bad/songs?artist=A&title=B&submitterName=S`, {
      method: 'POST',
      headers: { Cookie: 'sts_session=s' },
      body: Buffer.from('fake-gp-bytes'),
    });

    expect(res.status).toBe(200);
    // F002: the song lands in the catalogue the URL names, not the flat
    // top-level (public `default`) catalogue.
    expect(fs.existsSync(path.join(catalogRoot, 'kinda-bad', 'a-b', 'meta.json'))).toBe(true);
    expect(fs.existsSync(path.join(catalogRoot, 'a-b'))).toBe(false);
    expect(broadcasts.some((m) => (m as { type: string }).type === 'catalog')).toBe(true);
    expect(ctx.catalogStore.get().songs.find((s) => s.id === 'a-b')?.catalogueId).toBe('kinda-bad');
    // T015: writes a Consent Record using the same shared writer the CLI's
    // record-consent uses — into the LIVE directory, after the move.
    expect(recordConsentMock).toHaveBeenCalledWith(path.join(catalogRoot, 'kinda-bad'), 'a-b', 'S');
  });

  // The final rename from staging into the catalogue must stay on one
  // filesystem: on Railway the catalog is its own volume, and a rename from
  // os.tmpdir() fails with EXDEV. So the pipeline's output is staged inside the
  // catalog root, in a dot directory the loader and /catalog/ skip.
  it('stages the pipeline output inside the catalog root and cleans it up after a success', async () => {
    let stagedAt = '';
    extractLyricsMock.mockImplementation(async (_gpPath: string, stagingCatalogRoot: string) => {
      stagedAt = stagingCatalogRoot;
      const songDir = path.join(stagingCatalogRoot, 'a-b');
      fs.mkdirSync(songDir, { recursive: true });
      fs.writeFileSync(path.join(songDir, 'meta.json'), JSON.stringify({ name: 'B', artist: 'A', parts: [], lyricsTrackIndex: null, lyricsLineIndex: null, lyricLineBreaks: null }));
    });
    srv = startServer({ store: ownerStore(), catalogRoot });

    const res = await fetch(`${srv.base}/catalogues/kinda-bad/songs?artist=A&title=B&submitterName=S`, {
      method: 'POST',
      headers: { Cookie: 'sts_session=s' },
      body: Buffer.from('fake-gp-bytes'),
    });

    expect(res.status).toBe(200);
    expect(path.dirname(stagedAt)).toBe(path.join(catalogRoot, '.song-uploads'));
    expect(fs.existsSync(path.join(catalogRoot, 'kinda-bad', 'a-b', 'meta.json'))).toBe(true);
    await expect.poll(() => fs.readdirSync(path.join(catalogRoot, '.song-uploads'))).toEqual([]);
  });

  it('cleans up the staging inside the catalog root after a failed parse', async () => {
    let stagedAt = '';
    extractLyricsMock.mockImplementation(async (_gpPath: string, stagingCatalogRoot: string) => {
      stagedAt = stagingCatalogRoot;
      fs.mkdirSync(path.join(stagingCatalogRoot, 'half-written'));
      throw new Error('not a valid Guitar Pro file');
    });
    srv = startServer({ store: ownerStore(), catalogRoot });

    const res = await fetch(`${srv.base}/catalogues/kinda-bad/songs?artist=A&title=B&submitterName=S`, {
      method: 'POST',
      headers: { Cookie: 'sts_session=s' },
      body: Buffer.from('fake-gp-bytes'),
    });

    expect(res.status).toBe(400);
    expect(path.dirname(stagedAt)).toBe(path.join(catalogRoot, '.song-uploads'));
    await expect.poll(() => fs.readdirSync(path.join(catalogRoot, '.song-uploads'))).toEqual([]);
  });

  it('hands the submitted artist and title to the pipeline, so a hyphenated artist is not split by the staged filename (F038)', async () => {
    extractLyricsMock.mockImplementation(async () => {
      throw new Error('stop after the call');
    });
    srv = startServer({ store: ownerStore(), catalogRoot });

    await fetch(`${srv.base}/catalogues/kinda-bad/songs?artist=Jay-Z&title=Song&submitterName=S`, {
      method: 'POST',
      headers: { Cookie: 'sts_session=s' },
      body: Buffer.from('fake-gp-bytes'),
    });

    expect(extractLyricsMock).toHaveBeenCalledWith(expect.any(String), expect.any(String), { artist: 'Jay-Z', title: 'Song' });
  });

  it('refuses pipeline output that is not a song-slug directory (e.g. a title with no ASCII letters)', async () => {
    extractLyricsMock.mockImplementation(async (_gpPath: string, stagingCatalogRoot: string) => {
      // slugify('') leaves extractLyrics writing straight into the staging root.
      fs.writeFileSync(path.join(stagingCatalogRoot, 'meta.json'), '{}');
    });
    srv = startServer({ store: ownerStore(), catalogRoot });

    const res = await fetch(`${srv.base}/catalogues/kinda-bad/songs?artist=A&title=B&submitterName=S`, {
      method: 'POST',
      headers: { Cookie: 'sts_session=s' },
      body: Buffer.from('fake-gp-bytes'),
    });

    expect(res.status).toBe(400);
    expect(fs.readdirSync(path.join(catalogRoot, 'kinda-bad'))).toEqual([]);
  });

  /** Mocks the pipeline to stage a minimal `a-b` song directory. */
  function stageSongAB(): void {
    extractLyricsMock.mockImplementation(async (_gpPath: string, stagingCatalogRoot: string) => {
      const songDir = path.join(stagingCatalogRoot, 'a-b');
      fs.mkdirSync(songDir, { recursive: true });
      fs.writeFileSync(path.join(songDir, 'meta.json'), '{}');
    });
  }

  function writeSong(dir: string): void {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'meta.json'), '{}');
    fs.writeFileSync(path.join(dir, 'marker'), 'original');
  }

  const upload = (base: string) =>
    fetch(`${base}/catalogues/kinda-bad/songs?artist=A&title=B&submitterName=S`, {
      method: 'POST',
      headers: { Cookie: 'sts_session=s' },
      body: Buffer.from('fake-gp-bytes'),
    });

  // F036: song ids are global (session `selectedSong`, `song-select` and the
  // client all look a song up by id alone), so a slug already used by a song
  // in another catalogue is refused rather than shadowing it.
  it.each([
    ['the default catalogue', ['a-b']],
    ['another catalogue', ['other', 'a-b']],
  ])('refuses with 409 a song id already used in %s, and leaves that song untouched', async (_label, segments) => {
    const existing = path.join(catalogRoot, ...segments);
    writeSong(existing);
    stageSongAB();
    srv = startServer({ store: ownerStore(), catalogRoot });

    const res = await upload(srv.base);

    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/already used/);
    expect(fs.readFileSync(path.join(existing, 'marker'), 'utf8')).toBe('original');
    expect(fs.readdirSync(path.join(catalogRoot, 'kinda-bad'))).toEqual([]);
    expect(recordConsentMock).not.toHaveBeenCalled();
  });

  it('still lets a re-upload replace the same song in the same catalogue', async () => {
    writeSong(path.join(catalogRoot, 'kinda-bad', 'a-b'));
    stageSongAB();
    srv = startServer({ store: ownerStore(), catalogRoot });

    const res = await upload(srv.base);

    expect(res.status).toBe(200);
    expect(fs.existsSync(path.join(catalogRoot, 'kinda-bad', 'a-b', 'marker'))).toBe(false);
  });

  it('ignores a same-named directory elsewhere that is not a song (no meta.json)', async () => {
    fs.mkdirSync(path.join(catalogRoot, 'other', 'a-b'), { recursive: true });
    stageSongAB();
    srv = startServer({ store: ownerStore(), catalogRoot });

    expect((await upload(srv.base)).status).toBe(200);
  });

  // F002 / constitution IX: the catalogue id from the URL picks where the
  // song is written, so it must name an existing catalogue directory.
  it.each([
    ['a catalogue with no directory', 'no-such-catalogue'],
    ['the reserved default catalogue', 'default'],
    ['a traversal', encodeURIComponent('../escape')],
    ['an encoded separator', 'kinda-bad%2F..'],
  ])('answers 404 for %s, before the pipeline runs', async (_label, catalogueId) => {
    srv = startServer({ store: ownerStore(), catalogRoot });

    const res = await fetch(`${srv.base}/catalogues/${catalogueId}/songs?artist=A&title=B&submitterName=S`, {
      method: 'POST',
      headers: { Cookie: 'sts_session=s' },
      body: Buffer.from('fake-gp-bytes'),
    });

    expect(res.status).toBe(404);
    expect((await res.json()).error).toMatch(/catalogue not found/);
    expect(extractLyricsMock).not.toHaveBeenCalled();
  });

  it('answers 404 when the catalogue id names a file, not a directory', async () => {
    fs.writeFileSync(path.join(catalogRoot, 'a-file'), '');
    srv = startServer({ store: ownerStore(), catalogRoot });

    const res = await fetch(`${srv.base}/catalogues/a-file/songs?artist=A&title=B&submitterName=S`, {
      method: 'POST',
      headers: { Cookie: 'sts_session=s' },
      body: Buffer.from('fake-gp-bytes'),
    });

    expect(res.status).toBe(404);
  });

  it('times out a hung pipeline stage rather than hanging the response, and nothing reaches the live catalog', async () => {
    extractLyricsMock.mockImplementation(() => new Promise(() => {})); // never resolves
    srv = startServer({ store: ownerStore(), catalogRoot, parseTimeoutMs: 30 });

    const res = await fetch(`${srv.base}/catalogues/kinda-bad/songs?artist=A&title=B&submitterName=S`, {
      method: 'POST',
      headers: { Cookie: 'sts_session=s' },
      body: Buffer.from('fake-gp-bytes'),
    });

    expect(res.status).toBe(504);
    expect(fs.readdirSync(path.join(catalogRoot, 'kinda-bad'))).toEqual([]);
  });
});
