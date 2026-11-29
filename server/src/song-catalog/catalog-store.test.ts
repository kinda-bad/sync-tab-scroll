import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { LoadedCatalog } from './catalog-loader.js';
import { CatalogStore } from './catalog-store.js';

const EMPTY: LoadedCatalog = { catalogues: [], songs: [] };
const catalogWith = (id: string): LoadedCatalog => ({ catalogues: [{ id, name: id, public: true }], songs: [] });

/** A promise plus the function that resolves it, for scans a test finishes by hand. */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

describe('CatalogStore', () => {
  it('serves the initial catalog from get() without scanning', () => {
    let scans = 0;
    const initial = catalogWith('default');
    const store = new CatalogStore(async () => {
      scans++;
      return EMPTY;
    }, initial);

    expect(store.get()).toBe(initial);
    expect(scans).toBe(0);
  });

  it('load() scans once and serves that scan from get()', async () => {
    let scans = 0;
    const scanned = catalogWith('default');
    const store = await CatalogStore.load(async () => {
      scans++;
      return scanned;
    });

    expect(store.get()).toBe(scanned);
    expect(scans).toBe(1);
  });

  it('rescan() replaces the held catalog with a fresh scan', async () => {
    const results: LoadedCatalog[] = [EMPTY, catalogWith('pack')];
    const store = await CatalogStore.load(async () => results.shift()!);
    const before = store.get();

    await store.rescan();

    expect(store.get()).not.toBe(before);
    expect(store.get().catalogues.map((c) => c.id)).toEqual(['pack']);
  });

  // F013: the scan is async, so two rescans can overlap. They run one after
  // the other, so a slow earlier scan can never overwrite a later one.
  it('runs overlapping rescans in order, so the last one requested wins', async () => {
    const slow = deferred<LoadedCatalog>();
    const scans = [Promise.resolve(EMPTY), slow.promise, Promise.resolve(catalogWith('second'))];
    let started = 0;
    const store = await CatalogStore.load(() => {
      started++;
      return scans.shift()!;
    });

    const first = store.rescan();
    const second = store.rescan();
    await Promise.resolve();
    expect(started).toBe(2); // the second scan waits for the first

    slow.resolve(catalogWith('first'));
    await Promise.all([first, second]);

    expect(started).toBe(3);
    expect(store.get().catalogues.map((c) => c.id)).toEqual(['second']);
  });

  it('keeps serving the previous catalog when a rescan fails, and later rescans still run', async () => {
    const scans: Array<() => Promise<LoadedCatalog>> = [async () => catalogWith('one'), async () => Promise.reject(new Error('disk')), async () => catalogWith('three')];
    const store = await CatalogStore.load(() => scans.shift()!());

    await expect(store.rescan()).rejects.toThrow('disk');
    expect(store.get().catalogues.map((c) => c.id)).toEqual(['one']);

    await store.rescan();
    expect(store.get().catalogues.map((c) => c.id)).toEqual(['three']);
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

    it('rescans the same root, picking up an on-disk change', async () => {
      writeSong('creep');
      const store = await CatalogStore.fromDisk(catalogRoot);
      expect(store.get().songs.map((s) => s.id)).toEqual(['creep']);

      writeSong('bonus');
      await store.rescan();

      expect(store.get().songs.map((s) => s.id).sort()).toEqual(['bonus', 'creep']);
    });

    it('applies requireSongConsent to every scan', async () => {
      const store = await CatalogStore.fromDisk(catalogRoot, true);
      writeSong('creep'); // no consent record

      await store.rescan();

      expect(store.get().songs).toEqual([]);
    });
  });
});
