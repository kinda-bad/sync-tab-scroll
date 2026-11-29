#!/usr/bin/env node
import * as path from 'node:path';
import { loadScore, findLyricsSource, extractSyllables, extractSyllablesFromRawLine, buildTickToMs, buildMsToTick, buildPlaybackOrder } from './gp-parser.js';
import { readRawLyricsLines, readRawLyricsLine, readPassLyricsLines, countSyllables, alignLinesByTimestamp, type RawLyricsLine } from './line-breaks.js';
import { isLegacyGpFile, readGp5RawLyricsLine } from './gp5-lyrics.js';
import { searchLrclib, parseLrclibLinesWithTimestamps } from './lrclib.js';
import { buildLrc, passthroughLrc, type LrcPassLine } from './lrc-writer.js';
import { keepLineBreaks, publishSong, readExistingMeta, slugify, type CatalogMeta, type CatalogPartMeta } from './catalog.js';
import { runCli } from '@sync-tab-scroll/shared/cli';

/**
 * Format-dispatching raw-line read (pipeline.md "Legacy GP3–5 Raw-Line
 * Extraction", T005): legacy `FICHIER GUITAR PRO…` binaries go through the
 * GP5 lyrics-block parser (the zip/gpif reader would throw on a non-zip
 * file); GP7/8 zips keep the gpif path. Track/line indexes only apply to
 * the gpif layout — the GP5 block is score-global, one lyric track.
 */
export function readRawLyricsLineAuto(gpFilePath: string, trackIndex: number, lineIndex = 0): RawLyricsLine | null {
  return isLegacyGpFile(gpFilePath) ? readGp5RawLyricsLine(gpFilePath) : readRawLyricsLine(gpFilePath, trackIndex, lineIndex);
}

/** Multi-line variant of the dispatch above — for legacy files the GP5 line's own newlines are the author's line breaks, mirroring the gpif reader's split/trim/filter. */
function readRawLyricsLinesAuto(gpFilePath: string, trackIndex: number, lineIndex: number): string[] | null {
  if (!isLegacyGpFile(gpFilePath)) return readRawLyricsLines(gpFilePath, trackIndex, lineIndex);
  const raw = readGp5RawLyricsLine(gpFilePath);
  if (!raw) return null;
  const lines = raw.text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  return lines.length > 0 ? lines : null;
}

/**
 * The lyrics track's per-pass lyric lines (feature per-pass-lyrics): every
 * other non-empty GP lyric line, dispatched with GP semantics from its own
 * start bar, with its own display lines. Only GP7/8 zips: the GP5 reader
 * reads line 1 alone. A one-line pass line is one display line of all its
 * dispatched syllables (like the song line's no-break fallback); a multi-line
 * one is split at its own newlines, counted with `countSyllables`.
 */
export function readPassLines(gpFilePath: string, score: ReturnType<typeof loadScore>, trackIndex: number, mainLineIndex: number): (LrcPassLine & { rawLine: string; startBar: number })[] {
  if (isLegacyGpFile(gpFilePath)) return [];
  return readPassLyricsLines(gpFilePath, trackIndex, mainLineIndex).map((raw) => {
    const syllables = extractSyllablesFromRawLine(score, trackIndex, raw.text, raw.startBar);
    const lines = raw.text
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    return {
      line: raw.line,
      startBar: raw.startBar,
      rawLine: raw.text,
      syllables,
      lines,
      lineBreaks: lines.length > 1 ? lines.map(countSyllables) : [syllables.length],
    };
  });
}

/** A song's artist and title, as `meta.json` records them. */
export interface SongIdentity {
  artist: string;
  title: string;
}

/**
 * Reads artist and title from an `Artist-Title-MM-DD-YYYY.gp` filename. The
 * artist ends at the first hyphen, so a hyphenated artist ("Jay-Z") can't
 * round-trip through this shape; callers that know the real values pass
 * them to `extractLyrics` instead (F038).
 */
function parseSongFilename(gpFilePath: string): SongIdentity {
  const base = path.basename(gpFilePath);
  const match = base.match(/^(.+?)-(.+)-\d{2}-\d{2}-\d{4}\.gp$/i);
  if (!match) throw new Error(`Cannot parse artist/title from filename: ${base}`);
  return { artist: match[1], title: match[2] };
}

/**
 * Extracts `gpFilePath` into `<catalogRoot>/<artist-title slug>/`. `identity`
 * gives the artist and title directly; without it they are parsed from the
 * filename (the CLI's path).
 */
export async function extractLyrics(gpFilePath: string, catalogRoot: string, identity?: SongIdentity): Promise<void> {
  const { artist, title } = identity ?? parseSongFilename(gpFilePath);
  const songSlug = slugify(`${artist}-${title}`);

  const score = loadScore(gpFilePath);
  const source = findLyricsSource(score);

  const parts: CatalogPartMeta[] = score.tracks.map((track) => ({
    instrumentName: track.name,
    trackIndex: track.index,
  }));

  let lrcContent: string | null = null;
  let meta: CatalogMeta = {
    name: title,
    artist,
    parts,
    trackNames: score.tracks.map((track) => track.name),
    lyricsTrackIndex: null,
    lyricsLineIndex: null,
    lyricLineBreaks: null,
  };

  if (source) {
    // GP-semantics dispatch from the raw track-level line when it exists
    // (feedback F001 — alphaTab's applyLyrics diverges from GP: ties not
    // skipped, empty chunks burned only on playable beats); per-beat
    // walkSyllables stays the fallback for songs with no raw line.
    const rawLine = readRawLyricsLineAuto(gpFilePath, source.trackIndex, source.lineIndex);
    const syllables = rawLine
      ? extractSyllablesFromRawLine(score, source.trackIndex, rawLine.text, rawLine.startBar)
      : extractSyllables(score, source);
    // Per-pass lines ride on the raw-line path only (the fallback has no raw lines to dispatch).
    const passLines = rawLine ? readPassLines(gpFilePath, score, source.trackIndex, source.lineIndex) : [];
    const tickToMs = buildTickToMs(score);
    const rawLines = readRawLyricsLinesAuto(gpFilePath, source.trackIndex, source.lineIndex);

    let lines: string[];
    let lyricLineBreaks: number[];

    if (rawLines && rawLines.length > 1) {
      lines = rawLines;
      lyricLineBreaks = rawLines.map(countSyllables);
    } else {
      const lrclibResult = await searchLrclib(title, artist);
      if (lrclibResult?.syncedLyrics) {
        const timedLines = parseLrclibLinesWithTimestamps(lrclibResult.syncedLyrics);
        lines = timedLines.map((l) => l.text);
        lyricLineBreaks = alignLinesByTimestamp(syllables, timedLines, buildMsToTick(score));
      } else {
        lines = rawLines ?? [syllables.map((s) => s.text).join(' ')];
        lyricLineBreaks = [syllables.length];
      }
    }

    lyricLineBreaks = keepLineBreaks(readExistingMeta(path.join(catalogRoot, songSlug, 'meta.json')), lyricLineBreaks, {
      syllableCount: syllables.length,
      lineCount: lines.length,
      song: songSlug,
    });

    lrcContent = buildLrc(lines, lyricLineBreaks, syllables, buildPlaybackOrder(score), tickToMs, passLines);
    meta = { ...meta, lyricsTrackIndex: source.trackIndex, lyricsLineIndex: source.lineIndex, lyricLineBreaks };

    if (rawLine) {
      meta.lyricsRawLine = rawLine.text;
      if (rawLine.startBar !== 0) meta.lyricsRawLineStartBar = rawLine.startBar;
    }
    if (passLines.length > 0) {
      meta.lyricsPassLines = passLines.map(({ line, rawLine: text, startBar, lineBreaks: breaks }) => ({ line, rawLine: text, startBar, lineBreaks: breaks }));
    }
  } else {
    const lrclibResult = await searchLrclib(title, artist);
    if (lrclibResult?.syncedLyrics) {
      lrcContent = passthroughLrc(lrclibResult.syncedLyrics);
    }
  }

  publishSong(catalogRoot, songSlug, gpFilePath, lrcContent, meta);
}

async function main(): Promise<void> {
  const [gpFilePath, catalogRoot] = process.argv.slice(2);
  if (!gpFilePath || !catalogRoot) {
    console.error('Usage: extract-lyrics <source.gp> <catalogRoot>');
    process.exit(1);
  }
  await extractLyrics(gpFilePath, catalogRoot);
  console.log(`Published ${gpFilePath} -> ${catalogRoot}`);
}

runCli(import.meta.url, main);
