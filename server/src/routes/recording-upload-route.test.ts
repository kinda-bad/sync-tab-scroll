import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NullAccountStore } from '../accounts/null-store.js';
import type { AccountStore } from '../accounts/store.js';
import { makeTestContext } from '../test-context.js';
import { createRecordingUploadRequestHandler, type RecordingUploadRouteOptions } from './recording-upload-route.js';

/** Mounts the route on a throwaway server with a context whose rescan is a spy. */
function startServer(overrides: Partial<Omit<RecordingUploadRouteOptions, 'ctx'>> & { store: AccountStore; catalogRoot: string }) {
  const { store, ...rest } = overrides;
  const ctx = makeTestContext({ accountStore: store });
  const rescan = vi.spyOn(ctx.catalogStore, 'rescan').mockResolvedValue(undefined as never);
  const handler = createRecordingUploadRequestHandler({ ...rest, ctx });
  const server = http.createServer((req, res) => {
    if (handler(req, res)) return;
    res.writeHead(404).end();
  });
  server.listen(0);
  const { port } = server.address() as AddressInfo;
  return { base: `http://127.0.0.1:${port}`, rescan, close: () =>
      new Promise<void>((r) => {
        // Drop kept-alive sockets too, or a later test whose server lands on
        // the same port can reach this one through fetch's connection pool.
        server.close(() => r());
        server.closeAllConnections();
      }),
  };
}

function signedInStore(isOwner: boolean): AccountStore {
  const store = new NullAccountStore();
  store.getAuthSession = vi.fn(async () => ({ id: 's', userId: 'user-1', createdAt: 0, expiresAt: Date.now() + 100_000, revokedAt: null }));
  store.getUser = vi.fn(async () => ({ id: 'user-1', oauthProvider: 'google' as const, oauthSubject: 'sub', displayName: 'U', email: null, createdAt: 0 }));
  store.isOwner = vi.fn(async () => isOwner);
  return store;
}

/** A tiny constant-bitrate MP3: MPEG-1 Layer III, 128 kbps, 44.1 kHz frames with zeroed payloads. */
function cbrMp3(frameCount = 60): Buffer<ArrayBuffer> {
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0x00]);
  return Buffer.from(Buffer.concat(Array.from({ length: frameCount }, () => frame)));
}

/** Same, but the first frame carries a Xing tag (variable bitrate). */
function vbrMp3(): Buffer<ArrayBuffer> {
  const mp3 = cbrMp3();
  mp3.write('Xing', 36, 'latin1');
  return mp3;
}

const SESSION = { Cookie: 'sts_session=s' };

describe('recording upload route', () => {
  let catalogRoot: string;
  let songDir: string;
  let srv: ReturnType<typeof startServer>;

  function put(songId: string, body: Buffer<ArrayBuffer> | string, catalogueId = 'kinda-bad') {
    return fetch(`${srv.base}/catalogues/${catalogueId}/songs/${songId}/recording`, { method: 'PUT', headers: SESSION, body });
  }

  function stagingEntries(): string[] {
    const dir = path.join(catalogRoot, '.recording-uploads');
    return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  }

  beforeEach(() => {
    catalogRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'recording-upload-catalog-'));
    songDir = path.join(catalogRoot, 'kinda-bad', 'a-song');
    fs.mkdirSync(songDir, { recursive: true });
    fs.writeFileSync(path.join(songDir, 'meta.json'), JSON.stringify({ name: 'Song', artist: 'Artist' }));
  });

  afterEach(async () => {
    await srv?.close();
    fs.rmSync(catalogRoot, { recursive: true, force: true });
  });

  it('falls through for other paths and methods', async () => {
    srv = startServer({ store: signedInStore(true), catalogRoot });
    expect((await fetch(`${srv.base}/catalogues/kinda-bad/songs/a-song/recording`, { method: 'POST', headers: SESSION })).status).toBe(404);
    expect((await fetch(`${srv.base}/catalogues/kinda-bad/songs/a-song`, { method: 'PUT', headers: SESSION })).status).toBe(404);
  });

  it('answers 503 when switched off, before checking who is asking', async () => {
    const store = new NullAccountStore();
    srv = startServer({ store, catalogRoot, recordingUploadEnabled: false });
    const res = await fetch(`${srv.base}/catalogues/kinda-bad/songs/a-song/recording`, { method: 'PUT', body: cbrMp3() });
    expect(res.status).toBe(503);
  });

  it('answers 401 when not signed in', async () => {
    srv = startServer({ store: new NullAccountStore(), catalogRoot });
    const res = await fetch(`${srv.base}/catalogues/kinda-bad/songs/a-song/recording`, { method: 'PUT', body: cbrMp3() });
    expect(res.status).toBe(401);
  });

  it('answers 403 to a signed-in user who is not an owner', async () => {
    const store = signedInStore(false);
    srv = startServer({ store, catalogRoot });
    expect((await put('a-song', cbrMp3())).status).toBe(403);
    expect(store.isOwner).toHaveBeenCalledWith('kinda-bad', 'user-1');
  });

  it.each([
    ['a missing song', 'no-such-song', 'kinda-bad'],
    ['a missing catalogue', 'a-song', 'no-such-catalogue'],
    ['an invalid song id', 'A%20Song', 'kinda-bad'],
    ['a song id of ..', '..', 'kinda-bad'],
    ['an encoded path separator', 'a-song%2F..', 'kinda-bad'],
  ])('answers 404 for %s', async (_label, songId, catalogueId) => {
    srv = startServer({ store: signedInStore(true), catalogRoot });
    const res = await put(songId, cbrMp3(), catalogueId);
    expect(res.status).toBe(404);
    expect(fs.existsSync(path.join(catalogRoot, 'kinda-bad', 'recording.mp3'))).toBe(false);
    expect(fs.existsSync(path.join(catalogRoot, 'recording.mp3'))).toBe(false);
  });

  it('answers 404 for a folder that is not a song (no meta.json)', async () => {
    fs.mkdirSync(path.join(catalogRoot, 'kinda-bad', 'not-a-song'));
    srv = startServer({ store: signedInStore(true), catalogRoot });
    expect((await put('not-a-song', cbrMp3())).status).toBe(404);
  });

  it('answers 413 past the size limit and keeps nothing', async () => {
    srv = startServer({ store: signedInStore(true), catalogRoot, maxRecordingBytes: 1000 });
    const res = await put('a-song', cbrMp3());
    expect(res.status).toBe(413);
    expect(fs.existsSync(path.join(songDir, 'recording.mp3'))).toBe(false);
    expect(stagingEntries()).toEqual([]);
    expect(srv.rescan).not.toHaveBeenCalled();
  });

  it('answers 400 to a file that is not an MP3', async () => {
    srv = startServer({ store: signedInStore(true), catalogRoot });
    const res = await put('a-song', 'not audio at all');
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/not an MP3/);
    expect(fs.existsSync(path.join(songDir, 'recording.mp3'))).toBe(false);
    expect(stagingEntries()).toEqual([]);
  });

  it('answers 400 to a variable-bitrate MP3, with the command to fix it', async () => {
    srv = startServer({ store: signedInStore(true), catalogRoot });
    const res = await put('a-song', vbrMp3());
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain('ffmpeg -i in.mp3 -map 0:a -c:a libmp3lame -b:a 320k -write_xing 1 recording.mp3');
    expect(fs.existsSync(path.join(songDir, 'recording.mp3'))).toBe(false);
    expect(stagingEntries()).toEqual([]);
    expect(srv.rescan).not.toHaveBeenCalled();
  });

  it('writes the recording, rescans, and says whether the song has sync points', async () => {
    srv = startServer({ store: signedInStore(true), catalogRoot });
    const mp3 = cbrMp3();
    const res = await put('a-song', mp3);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, hasSyncPoints: false });
    expect(fs.readFileSync(path.join(songDir, 'recording.mp3')).equals(mp3)).toBe(true);
    expect(srv.rescan).toHaveBeenCalledTimes(1);
    expect(stagingEntries()).toEqual([]);
  });

  it('replaces an existing recording and reports sync points when meta.json has them', async () => {
    fs.writeFileSync(path.join(songDir, 'recording.mp3'), 'old');
    fs.writeFileSync(path.join(songDir, 'meta.json'), JSON.stringify({ name: 'Song', artist: 'Artist', syncPoints: [{ barIndex: 0, barOccurence: 0, barPosition: 0, millisecondOffset: 0 }] }));
    srv = startServer({ store: signedInStore(true), catalogRoot });
    const mp3 = cbrMp3(80);
    const res = await put('a-song', mp3);
    expect(await res.json()).toEqual({ ok: true, hasSyncPoints: true });
    expect(fs.readFileSync(path.join(songDir, 'recording.mp3')).equals(mp3)).toBe(true);
  });
});

describe('recordings list route', () => {
  let catalogRoot: string;
  let srv: ReturnType<typeof startServer>;

  function song(id: string, meta: object, recording = false) {
    const dir = path.join(catalogRoot, 'kinda-bad', id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta));
    if (recording) fs.writeFileSync(path.join(dir, 'recording.mp3'), 'x');
  }

  function list(catalogueId = 'kinda-bad', headers: Record<string, string> = SESSION) {
    return fetch(`${srv.base}/catalogues/${catalogueId}/recordings`, { headers });
  }

  beforeEach(() => {
    catalogRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'recording-list-catalog-'));
    fs.mkdirSync(path.join(catalogRoot, 'kinda-bad'));
  });

  afterEach(async () => {
    await srv?.close();
    fs.rmSync(catalogRoot, { recursive: true, force: true });
  });

  it('lists each song with its recording and sync point status, sorted by artist then name', async () => {
    const syncPoints = [{ barIndex: 0, barOccurence: 0, barPosition: 0, millisecondOffset: 0 }];
    song('b-both', { name: 'Both', artist: 'B' }, true);
    fs.writeFileSync(path.join(catalogRoot, 'kinda-bad', 'b-both', 'meta.json'), JSON.stringify({ name: 'Both', artist: 'B', syncPoints }));
    song('b-alone', { name: 'Alone', artist: 'B' }, true);
    song('a-none', { name: 'None', artist: 'A' });
    fs.mkdirSync(path.join(catalogRoot, 'kinda-bad', '.hidden'));
    fs.writeFileSync(path.join(catalogRoot, 'kinda-bad', '.hidden', 'meta.json'), '{}');
    fs.mkdirSync(path.join(catalogRoot, 'kinda-bad', 'not-a-song'));
    fs.writeFileSync(path.join(catalogRoot, 'kinda-bad', 'catalogue.json'), '{}');
    srv = startServer({ store: signedInStore(true), catalogRoot });

    const res = await list();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      songs: [
        { id: 'a-none', name: 'None', artist: 'A', hasRecording: false, hasSyncPoints: false },
        { id: 'b-alone', name: 'Alone', artist: 'B', hasRecording: true, hasSyncPoints: false },
        { id: 'b-both', name: 'Both', artist: 'B', hasRecording: true, hasSyncPoints: true },
      ],
    });
  });

  it('answers 503 when switched off', async () => {
    srv = startServer({ store: signedInStore(true), catalogRoot, recordingUploadEnabled: false });
    expect((await list()).status).toBe(503);
  });

  it('answers 401 when not signed in and 403 to a non-owner', async () => {
    srv = startServer({ store: new NullAccountStore(), catalogRoot });
    expect((await list('kinda-bad', {})).status).toBe(401);
    await srv.close();
    srv = startServer({ store: signedInStore(false), catalogRoot });
    expect((await list()).status).toBe(403);
  });

  it('answers 404 for a missing or invalid catalogue', async () => {
    srv = startServer({ store: signedInStore(true), catalogRoot });
    expect((await list('no-such-catalogue')).status).toBe(404);
    expect((await list('..')).status).toBe(404);
  });
});
