import { describe, expect, it } from 'vitest';
import type { LoadedCatalog } from './catalog-loader.js';
import { catalogFileAccess, createFileLinks, LINK_LIFETIME_MS } from './file-links.js';

const HOUR = 60 * 60 * 1000;
const NOW = Date.UTC(2026, 10, 30, 14, 25);
const secret = Buffer.alloc(32, 7);

function params(query: string): URLSearchParams {
  return new URLSearchParams(query);
}

describe('createFileLinks', () => {
  const links = createFileLinks(secret);

  it('verifies a link it signed', () => {
    const q = links.sign('band/song/song.gp', 1, NOW);
    expect(links.verify('band/song/song.gp', params(q), 1, NOW)).toBe(true);
  });

  it('gives the same link within one hour, and lasts at least 24 hours', () => {
    const q = links.sign('band/song/song.gp', 1, NOW);
    expect(links.sign('band/song/song.gp', 1, NOW + 30 * 60 * 1000)).toBe(q);
    expect(links.verify('band/song/song.gp', params(q), 1, NOW + 24 * HOUR - 1)).toBe(true);
    expect(LINK_LIFETIME_MS).toBe(24 * HOUR);
  });

  it('refuses an expired link', () => {
    const q = links.sign('band/song/song.gp', 1, NOW);
    expect(links.verify('band/song/song.gp', params(q), 1, NOW + 25 * HOUR)).toBe(false);
  });

  it('refuses a link signed for another file', () => {
    const q = links.sign('band/song/song.gp', 1, NOW);
    expect(links.verify('band/song/recording.mp3', params(q), 1, NOW)).toBe(false);
  });

  it('refuses a link from an older key epoch', () => {
    const q = links.sign('band/song/song.gp', 1, NOW);
    expect(links.verify('band/song/song.gp', params(q), 2, NOW)).toBe(false);
  });

  it('refuses a tampered signature or expiry, and a missing one', () => {
    const q = params(links.sign('band/song/song.gp', 1, NOW));
    const badSig = new URLSearchParams(q);
    badSig.set('sig', 'A' + q.get('sig')!.slice(1));
    const laterExp = new URLSearchParams(q);
    laterExp.set('exp', String(Number(q.get('exp')) + 3600));
    expect(links.verify('band/song/song.gp', badSig, 1, NOW)).toBe(false);
    expect(links.verify('band/song/song.gp', laterExp, 1, NOW)).toBe(false);
    expect(links.verify('band/song/song.gp', params(''), 1, NOW)).toBe(false);
    expect(links.verify('band/song/song.gp', params('exp=abc&sig=xyz'), 1, NOW)).toBe(false);
  });

  it('refuses a link signed with another secret', () => {
    const q = createFileLinks(Buffer.alloc(32, 9)).sign('band/song/song.gp', 1, NOW);
    expect(links.verify('band/song/song.gp', params(q), 1, NOW)).toBe(false);
  });
});

describe('catalogFileAccess', () => {
  const links = createFileLinks(secret);
  const catalog: LoadedCatalog = {
    catalogues: [
      { id: 'default', name: 'default', public: true },
      { id: 'open-band', name: 'open-band', public: true },
      { id: 'band', name: 'Band', public: false, salt: 's', hash: 'h', epoch: 3 },
    ],
    songs: [
      {
        id: 'flat-song',
        catalogueId: 'default',
        name: 'Flat',
        artist: 'A',
        gpFilePath: '/catalog/flat-song/x.gp',
        parts: [],
        lyricsLrc: null,
        lyricsTrackIndex: null,
        lyricsLineIndex: null,
        lyricLineBreaks: null,
        recordingPath: null,
        syncPoints: null,
      },
    ],
  };
  const canServe = catalogFileAccess(() => catalog, links, () => NOW);

  it('serves a public catalogue and a default song without a signature', () => {
    expect(canServe('open-band/song/x.gp', params(''))).toBe(true);
    expect(canServe('flat-song/x.gp', params(''))).toBe(true);
  });

  it('needs a signature for a private catalogue, checked against its current epoch', () => {
    expect(canServe('band/song/x.gp', params(''))).toBe(false);
    expect(canServe('band/song/x.gp', params(links.sign('band/song/x.gp', 3, NOW)))).toBe(true);
    expect(canServe('band/song/x.gp', params(links.sign('band/song/x.gp', 2, NOW)))).toBe(false);
  });

  it('refuses a folder the catalog does not know', () => {
    expect(canServe('unknown/song/x.gp', params(''))).toBe(false);
    expect(canServe('stray.gp', params(''))).toBe(false);
  });
});
