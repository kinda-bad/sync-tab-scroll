import { describe, expect, it } from 'vitest';
import type { CatalogSong } from '@sync-tab-scroll/shared';
import type { LoadedCatalog } from './catalog-loader.js';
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
});
