import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { LoadedCatalog } from './catalog-loader.js';
import { CatalogStore } from './catalog-store.js';

const EMPTY: LoadedCatalog = { catalogues: [], songs: [] };

describe('CatalogStore', () => {
  it('scans once on construction and serves that scan from get()', () => {
    let scans = 0;
    const scanned: LoadedCatalog = { catalogues: [{ id: 'default', name: 'default', public: true }], songs: [] };
    const store = new CatalogStore(() => {
      scans++;
      return scanned;
    });

    expect(scans).toBe(1);
    expect(store.get()).toBe(scanned);
    expect(store.get()).toBe(scanned);
    expect(scans).toBe(1);
  });

  it('rescan() replaces the held catalog with a fresh scan', () => {
    const results: LoadedCatalog[] = [EMPTY, { catalogues: [{ id: 'pack', name: 'Pack', public: true }], songs: [] }];
    const store = new CatalogStore(() => results.shift()!);
    const before = store.get();

    store.rescan();

    expect(store.get()).not.toBe(before);
    expect(store.get().catalogues.map((c) => c.id)).toEqual(['pack']);
  });

  describe('fromDisk', () => {
    let catalogRoot: string;

    beforeEach(() => {
      catalogRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'catalog-store-'));
    });

    afterEach(() => {
      fs.rmSync(catalogRoot, { recursive: true, force: true });
    });

    function writeSong(dirName: string) {
      const songDir = path.join(catalogRoot, dirName);
      fs.mkdirSync(songDir, { recursive: true });
      fs.writeFileSync(
        path.join(songDir, 'meta.json'),
        JSON.stringify({ name: 'Song', artist: 'Artist', parts: [], lyricsTrackIndex: null, lyricsLineIndex: null, lyricLineBreaks: null }),
      );
      fs.writeFileSync(path.join(songDir, 'song.gp'), '');
    }

    it('rescans the same root, picking up an on-disk change', () => {
      writeSong('creep');
      const store = CatalogStore.fromDisk(catalogRoot);
      expect(store.get().songs.map((s) => s.id)).toEqual(['creep']);

      writeSong('bonus');
      store.rescan();

      expect(store.get().songs.map((s) => s.id).sort()).toEqual(['bonus', 'creep']);
    });

    it('applies requireSongConsent to every scan', () => {
      const store = CatalogStore.fromDisk(catalogRoot, true);
      writeSong('creep'); // no consent record

      store.rescan();

      expect(store.get().songs).toEqual([]);
    });
  });
});
