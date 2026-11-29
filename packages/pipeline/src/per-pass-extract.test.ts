import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as at from '@coderline/alphatab';
import AdmZip from 'adm-zip';
import { describe, expect, it } from 'vitest';
import { extractLyrics } from './extract-lyrics.js';

/**
 * A real GP7 file for extractLyrics: the score comes from AlphaTex through
 * alphaTab's own Gp7Exporter, then the vocal track's <Lyrics> element is
 * replaced with hand-written lines (the exporter rebuilds lines from per-beat
 * lyrics and can't write a per-pass line's own <Offset>).
 */
function makeGp(tex: string, lyricLines: { text: string; offset: number }[], filename = 'Band-Song-01-02-2026.gp'): string {
  const settings = new at.Settings();
  const importer = new at.importer.AlphaTexImporter();
  importer.initFromString(tex, settings);
  const bytes = new at.exporter.Gp7Exporter().export(importer.readScore(), settings);
  const zip = new AdmZip(Buffer.from(bytes));
  const gpif = zip.getEntry('Content/score.gpif')!.getData().toString('utf8');
  const lines = lyricLines.map((l) => `<Line><Text><![CDATA[${l.text}]]></Text><Offset>${l.offset}</Offset></Line>`).join('');
  const patched = gpif.replace(/<Lyrics dispatched="true"\s*\/>|<Lyrics dispatched="true">[\s\S]*?<\/Lyrics>/, () => `<Lyrics dispatched="true">${lines}</Lyrics>`);
  zip.updateFile('Content/score.gpif', Buffer.from(patched, 'utf8'));
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'perpass-')), filename);
  zip.writeZip(file);
  return file;
}

// 120bpm, one quarter per bar: 1 |: 2 | 3 (ending 1) :| 4 (ending 2) → played 1 2 3 2 4.
const TEX = `\\tempo 120\n.\n\\track "V"\n\\ts 4 4 0.4.4 r r r | \\ro 0.4.4 r r r | \\ae 1 \\rc 2 0.4.4 r r r | \\ae 2 0.4.4 r r r`;

describe('extractLyrics with a per-pass lyric line', () => {
  it('publishes the pass line in meta.json and times its pass in the .lrc', async () => {
    const gp = makeGp(TEX, [
      { text: 'one\ntwo three\nfour', offset: 0 },
      { text: 'other', offset: 1 },
      { text: '', offset: 0 },
    ]);
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'perpass-root-'));
    await extractLyrics(gp, root);

    const meta = JSON.parse(fs.readFileSync(path.join(root, 'band-song', 'meta.json'), 'utf8'));
    expect(meta.lyricsPassLines).toEqual([{ line: 1, rawLine: 'other', startBar: 1, lineBreaks: [1] }]);
    expect(fs.readFileSync(path.join(root, 'band-song', 'lyrics.lrc'), 'utf8')).toBe(
      [
        '[00:00.00]one',
        '[00:00.00]',
        '[00:02.00]two three',
        '[00:04.00]',
        '[00:06.00]other', // bar 2, pass 2
        '[00:06.00]',
        '[00:08.00]four',
        '[00:08.00]',
        '',
      ].join('\n'),
    );
  });

  it('writes no lyricsPassLines key when the track has only its lyrics line', async () => {
    const gp = makeGp(TEX, [
      { text: 'one\ntwo three\nfour', offset: 0 },
      { text: '', offset: 0 },
    ]);
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'perpass-root-'));
    await extractLyrics(gp, root);
    const meta = JSON.parse(fs.readFileSync(path.join(root, 'band-song', 'meta.json'), 'utf8'));
    expect('lyricsPassLines' in meta).toBe(false);
  });
});

// F038: `Artist-Title-MM-DD-YYYY.gp` can't say where a hyphenated artist
// ends, so a caller that already knows the artist and title (the upload
// route) passes them instead of round-tripping through the filename.
describe('extractLyrics artist/title', () => {
  const LINES = [
    { text: 'one\ntwo three\nfour', offset: 0 },
    { text: '', offset: 0 },
  ];

  it('uses the given artist and title over the filename, so a hyphenated artist survives', async () => {
    const gp = makeGp(TEX, LINES, 'Jay-Z-Song-01-02-2026.gp');
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'perpass-root-'));
    await extractLyrics(gp, root, { artist: 'Jay-Z', title: 'Song' });
    const meta = JSON.parse(fs.readFileSync(path.join(root, 'jay-z-song', 'meta.json'), 'utf8'));
    expect(meta.artist).toBe('Jay-Z');
    expect(meta.name).toBe('Song');
  });

  it('still parses an old-style filename when no artist/title is given', async () => {
    const gp = makeGp(TEX, LINES, 'Band-Song Title-01-02-2026.gp');
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'perpass-root-'));
    await extractLyrics(gp, root);
    const meta = JSON.parse(fs.readFileSync(path.join(root, 'band-song-title', 'meta.json'), 'utf8'));
    expect(meta.artist).toBe('Band');
    expect(meta.name).toBe('Song Title');
  });
});
