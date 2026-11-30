import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { CatalogSong } from '@sync-tab-scroll/shared';
import { loadCatalog } from './catalog-loader.js';

/** A well-formed 64-byte key hash (hex). Its value never has to match a key here. */
const VALID_HASH = 'cd'.repeat(64);

let catalogRoot: string;

beforeEach(() => {
  catalogRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'catalog-'));
});

afterEach(() => {
  fs.rmSync(catalogRoot, { recursive: true, force: true });
});

function writeSong(dirName: string, opts: { meta?: object; gpFile?: boolean; lrc?: boolean; recording?: boolean | string } = {}) {
  const songDir = path.join(catalogRoot, dirName);
  fs.mkdirSync(songDir, { recursive: true });
  if (opts.meta !== null) {
    fs.writeFileSync(
      path.join(songDir, 'meta.json'),
      JSON.stringify(
        opts.meta ?? {
          name: 'Creep',
          artist: 'Radiohead',
          parts: [{ instrumentName: 'Guitar', trackIndex: 0 }],
          lyricsTrackIndex: 0,
          lyricsLineIndex: 0,
          lyricLineBreaks: [4],
        },
      ),
    );
  }
  if (opts.gpFile !== false) fs.writeFileSync(path.join(songDir, 'song.gp'), '');
  if (opts.lrc) fs.writeFileSync(path.join(songDir, 'lyrics.lrc'), '');
  if (opts.recording) {
    const fileName = typeof opts.recording === 'string' ? opts.recording : 'recording.mp3';
    fs.writeFileSync(path.join(songDir, fileName), 'id3-bytes');
  }
  return songDir;
}

/** A minimal valid FlatSyncPoint[] (alphaTab's shape) for meta.json fixtures. */
const SYNC_POINTS = [
  { barIndex: 0, barPosition: 0, barOccurence: 0, millisecondOffset: 0 },
  { barIndex: 8, barPosition: 0, barOccurence: 0, millisecondOffset: 12000 },
];

function metaWith(extra: object) {
  return {
    name: 'Creep',
    artist: 'Radiohead',
    parts: [{ instrumentName: 'Guitar', trackIndex: 0 }],
    lyricsTrackIndex: 0,
    lyricsLineIndex: 0,
    lyricLineBreaks: [4],
    ...extra,
  };
}

describe('loadCatalog', () => {
  // F013: the upload route rescans in the request path, so the scan is async.
  it('is asynchronous', () => {
    const pending = loadCatalog(catalogRoot);
    expect(pending).toBeInstanceOf(Promise);
    return pending;
  });

  it('ignores dot directories at the top level and inside catalogues (the catalog sync keeps its staging and backups there)', async () => {
    writeSong('.catalog-sync-backups');
    writeSong('band/.old-song');
    writeSong('band/real-song');

    const { songs } = await loadCatalog(catalogRoot);

    expect(songs.map((s) => s.id)).toEqual(['real-song']);
  });

  it('returns [] for a nonexistent catalogRoot', async () => {
    expect(await loadCatalog(path.join(catalogRoot, 'does-not-exist'))).toEqual({ catalogues: [], songs: [] });
  });

  it('loads a well-formed song directory into a matching CatalogSong', async () => {
    writeSong('creep');

    const { songs } = await loadCatalog(catalogRoot);

    expect(songs).toHaveLength(1);
    expect(songs[0]).toMatchObject({
      id: 'creep',
      name: 'Creep',
      artist: 'Radiohead',
      gpFilePath: '/catalog/creep/song.gp',
      parts: [{ instrumentName: 'Guitar', trackIndex: 0 }],
      lyricsLrc: null,
      lyricsTrackIndex: 0,
      lyricsLineIndex: 0,
      lyricLineBreaks: [4],
    });
  });


  it('passes lyricsRawLine (and start-bar offset) through from meta.json to CatalogSong', async () => {
    writeSong('creep', {
      meta: {
        name: 'Creep',
        artist: 'Radiohead',
        parts: [{ instrumentName: 'Guitar', trackIndex: 0 }],
        lyricsTrackIndex: 0,
        lyricsLineIndex: 0,
        lyricLineBreaks: [4],
        lyricsRawLine: 'When you were here be-fore',
        lyricsRawLineStartBar: 2,
      },
    });

    const { songs } = await loadCatalog(catalogRoot);

    expect(songs[0].lyricsRawLine).toBe('When you were here be-fore');
    expect(songs[0].lyricsRawLineStartBar).toBe(2);
  });

  it('passes lyricsPassLines through from meta.json to CatalogSong, and omits the key when meta.json has none', async () => {
    const lyricsPassLines = [{ line: 1, rawLine: 'la la', startBar: 3, lineBreaks: [2] }];
    writeSong('with-pass', {
      meta: {
        name: 'Song',
        artist: 'Band',
        parts: [{ instrumentName: 'Voice', trackIndex: 0 }],
        lyricsTrackIndex: 0,
        lyricsLineIndex: 0,
        lyricLineBreaks: [4],
        lyricsRawLine: 'do re mi fa',
        lyricsPassLines,
      },
    });
    writeSong('without-pass');

    const { songs } = await loadCatalog(catalogRoot);

    expect(songs.find((s) => s.id === 'with-pass')!.lyricsPassLines).toEqual(lyricsPassLines);
    expect('lyricsPassLines' in songs.find((s) => s.id === 'without-pass')!).toBe(false);
  });

  it('leaves lyricsRawLine undefined when meta.json omits it', async () => {
    writeSong('creep');

    const { songs } = await loadCatalog(catalogRoot);

    expect(songs[0].lyricsRawLine).toBeUndefined();
  });

  it('sets lyricsLrc to a URL path when lyrics.lrc is present', async () => {
    writeSong('creep', { lrc: true });

    const { songs } = await loadCatalog(catalogRoot);

    expect(songs[0].lyricsLrc).toBe('/catalog/creep/lyrics.lrc');
  });

  it('skips a directory missing meta.json without throwing, keeping valid ones', async () => {
    writeSong('broken', { meta: null as unknown as object });
    writeSong('creep');

    const { songs } = await loadCatalog(catalogRoot);

    expect(songs.map((s) => s.id)).toEqual(['creep']);
  });

  it('skips a directory with no .gp file without throwing, keeping valid ones', async () => {
    writeSong('no-gp', { gpFile: false });
    writeSong('creep');

    const { songs } = await loadCatalog(catalogRoot);

    expect(songs.map((s) => s.id)).toEqual(['creep']);
  });

  it('ignores a macOS AppleDouble (._*) sidecar and selects the real .gp', async () => {
    // A tar transfer that preserves xattrs (e.g. onto the Railway volume)
    // leaves a `._<name>.gp` companion beside the real file. It ends in
    // `.gp` and sorts/enumerates ahead of the real name, so a naive
    // `readdir().find()` picks the xattr blob and alphaTab can't parse it.
    // Create the sidecar first to bias enumeration toward the buggy pick.
    const songDir = path.join(catalogRoot, 'appledouble');
    fs.mkdirSync(songDir, { recursive: true });
    fs.writeFileSync(path.join(songDir, '._song.gp'), 'appledouble-xattr-blob');
    fs.writeFileSync(path.join(songDir, 'song.gp'), '');
    fs.writeFileSync(
      path.join(songDir, 'meta.json'),
      JSON.stringify({
        name: 'Creep',
        artist: 'Radiohead',
        parts: [{ instrumentName: 'Guitar', trackIndex: 0 }],
        lyricsTrackIndex: 0,
        lyricsLineIndex: 0,
        lyricLineBreaks: [4],
      }),
    );

    const { songs } = await loadCatalog(catalogRoot);

    expect(songs).toHaveLength(1);
    expect(songs[0].gpFilePath).toBe('/catalog/appledouble/song.gp');
  });

  it('loads every song regardless of consent.json when requireSongConsent is false (default)', async () => {
    writeSong('creep');

    const { songs } = await loadCatalog(catalogRoot, false);

    expect(songs.map((s) => s.id)).toEqual(['creep']);
  });

  it('excludes a song directory lacking a valid consent record when requireSongConsent is true', async () => {
    writeSong('creep');

    const { songs } = await loadCatalog(catalogRoot, true);

    expect(songs).toEqual([]);
  });

  it('includes a song directory with a valid consent record when requireSongConsent is true', async () => {
    const songDir = writeSong('creep');
    fs.writeFileSync(
      path.join(songDir, 'consent.json'),
      JSON.stringify({ submitterName: 'Alice', tosVersion: 'dev-placeholder', acceptedAt: 1 }),
    );

    const { songs } = await loadCatalog(catalogRoot, true);

    expect(songs.map((s) => s.id)).toEqual(['creep']);
  });
});

describe('loadCatalog recording discovery (T008/T009)', () => {
  it('exposes recordingPath (as a URL) and syncPoints when recording.mp3 and meta.syncPoints are both present', async () => {
    writeSong('creep', { recording: true, meta: metaWith({ syncPoints: SYNC_POINTS }) });

    const { songs } = await loadCatalog(catalogRoot);

    expect(songs[0].recordingPath).toBe('/catalog/creep/recording.mp3');
    expect(songs[0].syncPoints).toEqual(SYNC_POINTS);
  });

  it('leaves recordingPath null when no recording.mp3 is present (sync points in meta notwithstanding)', async () => {
    writeSong('creep', { meta: metaWith({ syncPoints: SYNC_POINTS }) });

    const { songs } = await loadCatalog(catalogRoot);

    expect(songs[0].recordingPath).toBeNull();
  });

  it('leaves syncPoints null when meta.json omits them', async () => {
    writeSong('creep', { recording: true });

    const { songs } = await loadCatalog(catalogRoot);

    expect(songs[0].syncPoints).toBeNull();
  });

  it('ignores a macOS AppleDouble (._recording.mp3) sidecar and only anchors on the real recording.mp3', async () => {
    const songDir = writeSong('creep', { meta: metaWith({ syncPoints: SYNC_POINTS }) });
    // AppleDouble xattr blob left by a tar transfer; must not be treated as the recording.
    fs.writeFileSync(path.join(songDir, '._recording.mp3'), 'xattr-blob');

    const { songs } = await loadCatalog(catalogRoot);

    // No real recording.mp3 written, so despite the sidecar the song is recording-less.
    expect(songs[0].recordingPath).toBeNull();
  });

  describe('defaultStartBar (per-song-default-start-point)', () => {
    it('passes a positive integer through as a 1-based bar number', async () => {
      writeSong('creep', { meta: metaWith({ defaultStartBar: 9 }) });

      const { songs } = await loadCatalog(catalogRoot);

      expect(songs[0].defaultStartBar).toBe(9);
    });

    it('omits the field when meta.json has none', async () => {
      writeSong('creep');

      const { songs } = await loadCatalog(catalogRoot);

      expect(songs[0]).not.toHaveProperty('defaultStartBar');
    });

    it.each([0, -1, 2.5, '9', null])('drops an invalid value (%j) with a warning naming the song, and still loads the song', async (value) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        writeSong('creep', { meta: metaWith({ defaultStartBar: value }) });

        const { songs } = await loadCatalog(catalogRoot);

        expect(songs).toHaveLength(1);
        expect(songs[0]).not.toHaveProperty('defaultStartBar');
        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn.mock.calls[0].join(' ')).toContain('creep');
        expect(warn.mock.calls[0].join(' ')).toContain('defaultStartBar');
      } finally {
        warn.mockRestore();
      }
    });
  });

  it('T009: treats a recording.mp3 with no sync points as recording-less (recordingPath null) and warns naming the song', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      writeSong('creep', { recording: true }); // recording present, no syncPoints in meta

      const { songs } = await loadCatalog(catalogRoot);

      expect(songs[0].recordingPath).toBeNull();
      expect(songs[0].syncPoints).toBeNull();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0].join(' ')).toContain('creep');
    } finally {
      warn.mockRestore();
    }
  });

  it('T009: does NOT warn for an ordinary song with neither a recording nor sync points', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      writeSong('creep');

      await loadCatalog(catalogRoot);

      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });
});

/** Writes a song directory nested one level inside a catalogue directory. */
function writeNestedSong(catalogueSlug: string, dirName: string) {
  const songDir = path.join(catalogRoot, catalogueSlug, dirName);
  fs.mkdirSync(songDir, { recursive: true });
  fs.writeFileSync(
    path.join(songDir, 'meta.json'),
    JSON.stringify({
      name: 'Creep',
      artist: 'Radiohead',
      parts: [{ instrumentName: 'Guitar', trackIndex: 0 }],
      lyricsTrackIndex: 0,
      lyricsLineIndex: 0,
      lyricLineBreaks: [4],
    }),
  );
  fs.writeFileSync(path.join(songDir, 'song.gp'), '');
  return songDir;
}

describe('loadCatalog catalogue discovery', () => {
  it('tags a flat song directory with catalogueId "default" and lists a public "default" Catalogue', async () => {
    writeSong('creep');

    const { catalogues, songs } = await loadCatalog(catalogRoot);

    expect(songs).toHaveLength(1);
    expect(songs[0].catalogueId).toBe('default');
    expect(catalogues).toContainEqual({ id: 'default', name: 'default', public: true });
  });

  it('treats a subdirectory containing catalogue.json as a private Catalogue and tags its nested songs', async () => {
    fs.mkdirSync(path.join(catalogRoot, 'premium-pack'), { recursive: true });
    fs.writeFileSync(
      path.join(catalogRoot, 'premium-pack', 'catalogue.json'),
      JSON.stringify({ name: 'Premium Pack', salt: 'ab12', hash: VALID_HASH }),
    );
    writeNestedSong('premium-pack', 'creep');

    const { catalogues, songs } = await loadCatalog(catalogRoot);

    const premium = catalogues.find((c) => c.id === 'premium-pack');
    expect(premium).toMatchObject({ id: 'premium-pack', name: 'Premium Pack', public: false });
    expect(songs.map((s) => ({ id: s.id, catalogueId: s.catalogueId }))).toContainEqual({ id: 'creep', catalogueId: 'premium-pack' });
  });

  it('defaults a private catalogue\'s epoch to 1 when catalogue.json omits it (T012)', async () => {
    fs.mkdirSync(path.join(catalogRoot, 'premium-pack'), { recursive: true });
    fs.writeFileSync(
      path.join(catalogRoot, 'premium-pack', 'catalogue.json'),
      JSON.stringify({ name: 'Premium Pack', salt: 'ab12', hash: VALID_HASH }), // no epoch
    );
    writeNestedSong('premium-pack', 'creep');

    const premium = (await loadCatalog(catalogRoot)).catalogues.find((c) => c.id === 'premium-pack');
    expect(premium?.epoch).toBe(1);
  });

  it('reads a private catalogue\'s epoch from catalogue.json when present (T012)', async () => {
    fs.mkdirSync(path.join(catalogRoot, 'premium-pack'), { recursive: true });
    fs.writeFileSync(
      path.join(catalogRoot, 'premium-pack', 'catalogue.json'),
      JSON.stringify({ name: 'Premium Pack', salt: 'ab12', hash: VALID_HASH, epoch: 3 }),
    );
    writeNestedSong('premium-pack', 'creep');

    const premium = (await loadCatalog(catalogRoot)).catalogues.find((c) => c.id === 'premium-pack');
    expect(premium?.epoch).toBe(3);
  });

  // F043: a catalogue.json that parses but has the wrong shape can never be
  // unlocked. Skip it, with an error naming the problem, so the operator
  // sees it, and never serve its songs.
  it.each([
    ['a hash shorter than 64 bytes', { name: 'Premium Pack', salt: 'ab12', hash: 'deadbeef' }],
    ['no salt', { name: 'Premium Pack', hash: 'cd'.repeat(64) }],
    ['a string epoch', { name: 'Premium Pack', salt: 'ab12', hash: 'cd'.repeat(64), epoch: '2' }],
  ])('skips a private catalogue whose catalogue.json has %s, and logs why', async (_label, record) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    fs.mkdirSync(path.join(catalogRoot, 'premium-pack'), { recursive: true });
    fs.writeFileSync(path.join(catalogRoot, 'premium-pack', 'catalogue.json'), JSON.stringify(record));
    writeNestedSong('premium-pack', 'creep');

    const { catalogues, songs } = await loadCatalog(catalogRoot);

    expect(catalogues.find((c) => c.id === 'premium-pack')).toBeUndefined();
    expect(songs.find((s) => s.catalogueId === 'premium-pack')).toBeUndefined();
    expect(error).toHaveBeenCalledWith(expect.stringContaining('premium-pack'), expect.anything());
    error.mockRestore();
  });

  it('treats a subdirectory with nested song dirs but no catalogue.json as a public Catalogue', async () => {
    writeNestedSong('free-pack', 'creep');

    const { catalogues, songs } = await loadCatalog(catalogRoot);

    const free = catalogues.find((c) => c.id === 'free-pack');
    expect(free).toMatchObject({ id: 'free-pack', public: true });
    expect(songs.find((s) => s.id === 'creep')?.catalogueId).toBe('free-pack');
  });

  it('rewrites a nested song\'s gpFilePath to include the catalogue slug', async () => {
    writeNestedSong('premium-pack', 'creep');
    fs.writeFileSync(
      path.join(catalogRoot, 'premium-pack', 'catalogue.json'),
      JSON.stringify({ name: 'Premium Pack', salt: 'ab12', hash: VALID_HASH }),
    );

    const { songs } = await loadCatalog(catalogRoot);

    expect(songs.find((s) => s.id === 'creep')?.gpFilePath).toBe('/catalog/premium-pack/creep/song.gp');
  });
});
