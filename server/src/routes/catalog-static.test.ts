import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Writable } from 'node:stream';
import { finished } from 'node:stream/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { LoadedCatalog } from '../song-catalog/catalog-loader.js';
import { catalogFileAccess, createFileLinks } from '../song-catalog/file-links.js';
import { createCatalogRequestHandler } from './catalog-static.js';

/** The cases below test serving itself; access is covered by 'private catalogue files'. */
const allowAll = () => true;

let catalogRoot: string;

beforeEach(() => {
  catalogRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'catalog-static-'));
});

afterEach(() => {
  fs.rmSync(catalogRoot, { recursive: true, force: true });
});

function fakeReq(url: string, headers: Record<string, string> = {}): IncomingMessage {
  return { url, headers } as unknown as IncomingMessage;
}

function fakeRes() {
  const chunks: Buffer[] = [];
  let statusCode: number | undefined;
  let headers: Record<string, string> | undefined;
  const stream = new Writable({
    write(chunk, _enc, cb) {
      chunks.push(Buffer.from(chunk));
      cb();
    },
  }) as unknown as ServerResponse & { chunks: Buffer[]; statusCode?: number; headers?: Record<string, string> };
  stream.writeHead = ((code: number, hdrs?: Record<string, string>) => {
    statusCode = code;
    headers = hdrs;
    return stream;
  }) as unknown as typeof stream.writeHead;
  Object.defineProperty(stream, 'statusCode', { get: () => statusCode });
  Object.defineProperty(stream, 'headers', { get: () => headers });
  Object.defineProperty(stream, 'chunks', { get: () => chunks });
  return stream;
}

describe('createCatalogRequestHandler', () => {
  it('returns false and writes nothing for a URL not under /catalog/', () => {
    fs.writeFileSync(path.join(catalogRoot, 'song.gp'), 'data');
    const handler = createCatalogRequestHandler(catalogRoot, allowAll);
    const res = fakeRes();

    const handled = handler(fakeReq('/other/path'), res);

    expect(handled).toBe(false);
    expect(res.statusCode).toBeUndefined();
  });

  it.each(['/catalog/.catalog-sync.json', '/catalog/.catalog-sync-backups/x/meta.json', '/catalog/band/.hidden', '/catalog/band/%2Esecret'])('refuses a dot path %s with 404 (sync manifest, staging, backups)', (url) => {
    fs.writeFileSync(path.join(catalogRoot, '.catalog-sync.json'), '{}');
    fs.mkdirSync(path.join(catalogRoot, '.catalog-sync-backups/x'), { recursive: true });
    fs.writeFileSync(path.join(catalogRoot, '.catalog-sync-backups/x/meta.json'), '{}');
    fs.mkdirSync(path.join(catalogRoot, 'band'));
    fs.writeFileSync(path.join(catalogRoot, 'band/.hidden'), 'x');
    fs.writeFileSync(path.join(catalogRoot, 'band/.secret'), 'x');
    const handler = createCatalogRequestHandler(catalogRoot, allowAll);
    const res = fakeRes();

    expect(handler(fakeReq(url), res)).toBe(true);
    expect(res.statusCode).toBe(404);
  });

  it.each(['/catalog/band/catalogue.json', '/catalog/band/song/meta.json', '/catalog/band/song/consent.json', '/catalog/README.md', '/catalog/band/song/song.gp.bak-prepatch'])(
    'serves only tab, lyrics and audio files: %s is 404',
    (url) => {
      const file = path.join(catalogRoot, decodeURIComponent(url.slice('/catalog/'.length)));
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, '{}');
      const handler = createCatalogRequestHandler(catalogRoot, allowAll);
      const res = fakeRes();

      expect(handler(fakeReq(url), res)).toBe(true);
      expect(res.statusCode).toBe(404);
    },
  );

  it('serves an existing file with the right content-type', async () => {
    fs.writeFileSync(path.join(catalogRoot, 'song.gp'), 'binary-content');
    const handler = createCatalogRequestHandler(catalogRoot, allowAll);
    const res = fakeRes();

    const handled = handler(fakeReq('/catalog/song.gp'), res);
    await finished(res);

    expect(handled).toBe(true);
    expect(res.statusCode).toBe(200);
    expect(res.headers).toMatchObject({ 'Content-Type': 'application/octet-stream' });
    expect(Buffer.concat(res.chunks).toString()).toBe('binary-content');
  });

  it('serves a .lrc file with a text content-type', async () => {
    fs.writeFileSync(path.join(catalogRoot, 'lyrics.lrc'), '[00:01.00]hi');
    const handler = createCatalogRequestHandler(catalogRoot, allowAll);
    const res = fakeRes();

    handler(fakeReq('/catalog/lyrics.lrc'), res);
    await finished(res);

    expect(res.headers).toMatchObject({ 'Content-Type': 'text/plain; charset=utf-8' });
  });

  it('serves an .mp3 file with an audio/mpeg content-type (T010)', async () => {
    fs.writeFileSync(path.join(catalogRoot, 'recording.mp3'), 'id3-bytes');
    const handler = createCatalogRequestHandler(catalogRoot, allowAll);
    const res = fakeRes();

    handler(fakeReq('/catalog/recording.mp3'), res);
    await finished(res);

    expect(res.headers).toMatchObject({ 'Content-Type': 'audio/mpeg' });
  });

  it('404s a nonexistent file', () => {
    const handler = createCatalogRequestHandler(catalogRoot, allowAll);
    const res = fakeRes();

    const handled = handler(fakeReq('/catalog/nope.gp'), res);

    expect(handled).toBe(true);
    expect(res.statusCode).toBe(404);
  });

  describe('HTTP Range support (T011)', () => {
    // A 12-byte body so byte offsets are easy to reason about.
    const body = 'ABCDEFGHIJKL';

    it('advertises Accept-Ranges: bytes and still returns a full 200 when no Range header is sent', async () => {
      fs.writeFileSync(path.join(catalogRoot, 'recording.mp3'), body);
      const handler = createCatalogRequestHandler(catalogRoot, allowAll);
      const res = fakeRes();

      handler(fakeReq('/catalog/recording.mp3'), res);
      await finished(res);

      expect(res.statusCode).toBe(200);
      expect(res.headers).toMatchObject({ 'Content-Type': 'audio/mpeg', 'Accept-Ranges': 'bytes' });
      expect(Buffer.concat(res.chunks).toString()).toBe(body);
    });

    it('returns 206 with the requested slice and a correct inclusive Content-Range for a valid Range', async () => {
      fs.writeFileSync(path.join(catalogRoot, 'recording.mp3'), body);
      const handler = createCatalogRequestHandler(catalogRoot, allowAll);
      const res = fakeRes();

      handler(fakeReq('/catalog/recording.mp3', { range: 'bytes=3-7' }), res);
      await finished(res);

      expect(res.statusCode).toBe(206);
      expect(res.headers).toMatchObject({
        'Content-Type': 'audio/mpeg',
        'Accept-Ranges': 'bytes',
        'Content-Range': `bytes 3-7/${body.length}`,
        'Content-Length': '5',
      });
      expect(Buffer.concat(res.chunks).toString()).toBe('DEFGH');
    });

    it('treats an open-ended Range (bytes=N-) as running to the last byte', async () => {
      fs.writeFileSync(path.join(catalogRoot, 'recording.mp3'), body);
      const handler = createCatalogRequestHandler(catalogRoot, allowAll);
      const res = fakeRes();

      handler(fakeReq('/catalog/recording.mp3', { range: 'bytes=9-' }), res);
      await finished(res);

      expect(res.statusCode).toBe(206);
      expect(res.headers).toMatchObject({ 'Content-Range': `bytes 9-11/${body.length}` });
      expect(Buffer.concat(res.chunks).toString()).toBe('JKL');
    });

    it('returns 416 with Content-Range bytes */size for an unsatisfiable Range (start past EOF)', async () => {
      fs.writeFileSync(path.join(catalogRoot, 'recording.mp3'), body);
      const handler = createCatalogRequestHandler(catalogRoot, allowAll);
      const res = fakeRes();

      handler(fakeReq('/catalog/recording.mp3', { range: 'bytes=99-120' }), res);
      await finished(res);

      expect(res.statusCode).toBe(416);
      expect(res.headers).toMatchObject({ 'Content-Range': `bytes */${body.length}` });
    });

    it('ignores an unparseable Range header and serves a full 200', async () => {
      fs.writeFileSync(path.join(catalogRoot, 'recording.mp3'), body);
      const handler = createCatalogRequestHandler(catalogRoot, allowAll);
      const res = fakeRes();

      handler(fakeReq('/catalog/recording.mp3', { range: 'pages=1-2' }), res);
      await finished(res);

      expect(res.statusCode).toBe(200);
      expect(Buffer.concat(res.chunks).toString()).toBe(body);
    });
  });

  it('404s a path-traversal attempt rather than escaping catalogRoot', () => {
    const handler = createCatalogRequestHandler(catalogRoot, allowAll);
    const res = fakeRes();

    const handled = handler(fakeReq('/catalog/../../etc/passwd'), res);

    expect(handled).toBe(true);
    expect(res.statusCode).toBe(404);
  });

  describe('private catalogue files (plan-private-catalogue-file-access)', () => {
    const links = createFileLinks(Buffer.alloc(32, 5));
    const catalog: LoadedCatalog = {
      catalogues: [
        { id: 'open-band', name: 'open-band', public: true },
        { id: 'band', name: 'Band', public: false, salt: 's', hash: 'h', epoch: 1 },
      ],
      songs: [],
    };
    const body = 'recording-bytes';
    let handler: ReturnType<typeof createCatalogRequestHandler>;

    beforeEach(() => {
      for (const dir of ['band/song', 'open-band/song', 'unknown/song']) {
        fs.mkdirSync(path.join(catalogRoot, dir), { recursive: true });
        fs.writeFileSync(path.join(catalogRoot, dir, 'recording.mp3'), body);
        fs.writeFileSync(path.join(catalogRoot, dir, 'My Song.gp'), 'tab');
      }
      handler = createCatalogRequestHandler(catalogRoot, catalogFileAccess(() => catalog, links));
    });

    async function get(url: string, headers: Record<string, string> = {}) {
      const res = fakeRes();
      handler(fakeReq(url, headers), res);
      if (res.statusCode === 200 || res.statusCode === 206) await finished(res);
      return res;
    }

    it('404s a private file without a signature', async () => {
      expect((await get('/catalog/band/song/recording.mp3')).statusCode).toBe(404);
    });

    it('serves a private file with a valid signature, including a Range request', async () => {
      const q = links.sign('band/song/recording.mp3', 1, Date.now());
      const full = await get(`/catalog/band/song/recording.mp3?${q}`);
      expect(full.statusCode).toBe(200);
      expect(Buffer.concat(full.chunks).toString()).toBe(body);
      const part = await get(`/catalog/band/song/recording.mp3?${q}`, { range: 'bytes=0-3' });
      expect(part.statusCode).toBe(206);
    });

    it('checks the signature against the decoded path (a filename with a space)', async () => {
      const q = links.sign('band/song/My Song.gp', 1, Date.now());
      expect((await get(`/catalog/band/song/My%20Song.gp?${q}`)).statusCode).toBe(200);
    });

    it('404s a link signed for another file, an expired link and any .. path, even a validly signed one', async () => {
      const gp = links.sign('band/song/My Song.gp', 1, Date.now());
      expect((await get(`/catalog/band/song/recording.mp3?${gp}`)).statusCode).toBe(404);
      const old = links.sign('band/song/recording.mp3', 1, Date.now() - 30 * 60 * 60 * 1000);
      expect((await get(`/catalog/band/song/recording.mp3?${old}`)).statusCode).toBe(404);
      const rec = links.sign('band/song/recording.mp3', 1, Date.now());
      expect((await get(`/catalog/open-band/../band/song/recording.mp3`)).statusCode).toBe(404);
      expect((await get(`/catalog/band/x/../song/recording.mp3?${rec}`)).statusCode).toBe(404);
    });

    it('serves a public catalogue unsigned and 404s a folder the catalog does not know', async () => {
      expect((await get('/catalog/open-band/song/recording.mp3')).statusCode).toBe(200);
      expect((await get('/catalog/unknown/song/recording.mp3')).statusCode).toBe(404);
    });
  });
});
