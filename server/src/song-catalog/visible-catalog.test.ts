import { describe, expect, it } from 'vitest';
import type { CatalogSong } from '@sync-tab-scroll/shared';
import type { LoadedCatalog } from './catalog-loader.js';
import { createFileLinks } from './file-links.js';
import { visibleCatalog } from './visible-catalog.js';

function song(id: string, catalogueId: string): CatalogSong {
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

const mixedCatalog: LoadedCatalog = {
  catalogues: [
    { id: 'default', name: 'default', public: true },
    { id: 'premium-pack', name: 'Premium Pack', public: false, salt: 'ab12', hash: 'deadbeef' },
  ],
  songs: [song('creep', 'default'), song('bonus', 'premium-pack')],
};

describe('visibleCatalog', () => {
  it('excludes a locked private catalogue entirely — both its songs and its metadata — for a session that has not unlocked it', () => {
    const result = visibleCatalog(mixedCatalog, { unlockedCatalogueIds: [] });

    expect(result.songs.map((s) => s.id)).toEqual(['creep']);
    // The locked catalogue's metadata is withheld too: the client never learns
    // it exists, its id, or its name (infrastructure.md).
    expect(result.catalogues.map((c) => c.id)).toEqual(['default']);
  });

  it('includes a private catalogue\'s metadata and songs once the session has unlocked it', () => {
    const result = visibleCatalog(mixedCatalog, { unlockedCatalogueIds: ['premium-pack'] });

    expect(result.catalogues.map((c) => c.id).sort()).toEqual(['default', 'premium-pack']);
    expect(result.songs.map((s) => s.id).sort()).toEqual(['bonus', 'creep']);
  });

  it('never leaks salt/hash in the returned catalogue metadata', () => {
    const result = visibleCatalog(mixedCatalog, { unlockedCatalogueIds: ['premium-pack'] });

    for (const c of result.catalogues) {
      expect(c).not.toHaveProperty('salt');
      expect(c).not.toHaveProperty('hash');
    }
  });

  it('T006: includes a private catalogue the requester owns, even though no one has unlocked it', () => {
    const result = visibleCatalog(mixedCatalog, { unlockedCatalogueIds: [] }, ['premium-pack']);

    expect(result.catalogues.map((c) => c.id).sort()).toEqual(['default', 'premium-pack']);
    expect(result.songs.map((s) => s.id).sort()).toEqual(['bonus', 'creep']);
  });

  it('T006: an ownedCatalogueIds entry for an unknown/unloaded catalogue is inert (no crash, no leak)', () => {
    const result = visibleCatalog(mixedCatalog, { unlockedCatalogueIds: [] }, ['ghost-catalogue']);

    expect(result.catalogues.map((c) => c.id)).toEqual(['default']);
  });

  it('T006: defaults ownedCatalogueIds to none when omitted (existing call sites unaffected)', () => {
    const result = visibleCatalog(mixedCatalog, { unlockedCatalogueIds: [] });

    expect(result.catalogues.map((c) => c.id)).toEqual(['default']);
  });

  describe('file links', () => {
    const links = createFileLinks(Buffer.alloc(32, 1));
    const now = Date.UTC(2026, 10, 30, 12);
    const withFiles: LoadedCatalog = {
      catalogues: mixedCatalog.catalogues.map((c) => (c.id === 'premium-pack' ? { ...c, epoch: 2 } : c)),
      songs: [
        song('creep', 'default'),
        { ...song('bonus', 'premium-pack'), gpFilePath: '/catalog/premium-pack/bonus/Bonus Song.gp', lyricsLrc: '/catalog/premium-pack/bonus/lyrics.lrc', recordingPath: '/catalog/premium-pack/bonus/recording.mp3' },
        { ...song('plain', 'premium-pack'), gpFilePath: '/catalog/premium-pack/plain/p.gp' },
      ],
    };

    it('signs every file of a private catalogue song, and leaves public songs and missing files alone', () => {
      const result = visibleCatalog(withFiles, { unlockedCatalogueIds: ['premium-pack'] }, [], links, now);
      const byId = new Map(result.songs.map((s) => [s.id, s]));

      expect(byId.get('creep')!.gpFilePath).toBe('/catalog/creep/song.gp');
      const bonus = byId.get('bonus')!;
      expect(bonus.gpFilePath).toBe(`/catalog/premium-pack/bonus/Bonus Song.gp?${links.sign('premium-pack/bonus/Bonus Song.gp', 2, now)}`);
      expect(bonus.lyricsLrc).toBe(`/catalog/premium-pack/bonus/lyrics.lrc?${links.sign('premium-pack/bonus/lyrics.lrc', 2, now)}`);
      expect(bonus.recordingPath).toBe(`/catalog/premium-pack/bonus/recording.mp3?${links.sign('premium-pack/bonus/recording.mp3', 2, now)}`);
      const plain = byId.get('plain')!;
      expect(plain.lyricsLrc).toBeNull();
      expect(plain.recordingPath).toBeNull();
    });

    it('leaves the loaded catalog untouched', () => {
      visibleCatalog(withFiles, { unlockedCatalogueIds: ['premium-pack'] }, [], links, now);
      expect(withFiles.songs[1]!.gpFilePath).toBe('/catalog/premium-pack/bonus/Bonus Song.gp');
    });
  });
});
