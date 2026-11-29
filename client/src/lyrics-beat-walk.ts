import * as at from '@coderline/alphatab';
import { walkSyllables, walkSyllablesFromRawLine, syllableLineMapper, startsNewLyricRun, type Syllable, type PlacedSyllable } from '@sync-tab-scroll/shared';

export type { Syllable };

/**
 * Live beat-walk (infrastructure.md In-Tab Lyrics Overlay): walks the
 * lyrics-bearing track's beats in the already-loaded score and returns the
 * flat, ordered syllable stream — not a pipeline-published tick map
 * (constitution Principle V; datamodel.md Normalization Rules). Works
 * regardless of which track is currently rendered/viewed, since tick
 * position is score-global, not per-track.
 *
 * `Beat.lyrics` is indexed by lyric line/channel, not syllable (GP supports
 * multiple simultaneous lyric channels) — `lyricsLineIndex` (datamodel.md,
 * almost always `0`) tells us which channel to read.
 *
 * Thin call-through to the shared walk (`packages/shared/src/
 * lyrics-walk.ts#walkSyllables`) — also used by the pipeline's
 * `extractSyllables`, so the two implementations can't drift apart again
 * (constitution Principle II). See that module's doc comment for the tick
 * source and tie-aware dedup rationale, and the alphaTab GH #2727 caveat.
 */
export function walkLyricBeats(score: at.model.Score, lyricsTrackIndex: number, lyricsLineIndex: number): Syllable[] {
  return walkSyllables(score, { trackIndex: lyricsTrackIndex, lineIndex: lyricsLineIndex });
}

/**
 * GP-semantics syllable derivation (feedback F001): when the song's meta
 * provides `lyricsRawLine` (datamodel.md), the overlay's syllable stream comes
 * from re-dispatching it with GP's own semantics instead of trusting the
 * per-beat `beat.lyrics` alphaTab's divergent `applyLyrics` produced at score
 * load. Thin call-through to the shared `walkSyllablesFromRawLine`
 * (`packages/shared/src/lyrics-raw-line.ts`), the same function the
 * pipeline's `.lrc` uses. `walkLyricBeats` stays the fallback when the field
 * is absent (legacy/personal catalog songs).
 *
 * Dispatch starts at the first beat of `startBar` (0-based, the line's GPIF
 * `<Offset>`: `lyricsRawLineStartBar`, or a per-pass line's `startBar`,
 * feature per-pass-lyrics), like the pipeline's.
 */
export function walkLyricBeatsFromRawLine(score: at.model.Score, lyricsTrackIndex: number, rawLine: string, startBar = 0): Syllable[] {
  return walkSyllablesFromRawLine(score, lyricsTrackIndex, rawLine, startBar);
}

/**
 * Regroups syllables already placed on the playback timeline
 * (`unrollSyllables`, whose `sourceIndex` points into the flat written
 * stream `groupIntoLines(...).flat()`) back into the song's lines, for the
 * ticker's whole-line mode (lyrics-ticker-scroll-modes). A line starts at
 * each written line break, and again whenever playback jumps back (a
 * repeat), so a repeated line is its own line on each pass. A per-pass
 * line's syllables (`line` set, feature per-pass-lyrics) are grouped by that
 * line's own breaks (`passLineBreaks`, keyed by `line`) and never share a
 * line with the song line's (`startsNewLyricRun`, as the `.lrc` does).
 */
export function groupPlacedIntoLines<T extends Pick<PlacedSyllable, 'sourceIndex' | 'line'>>(
  placed: T[],
  lyricLineBreaks: number[],
  passLineBreaks: Map<number, number[]> = new Map(),
): T[][] {
  // 'clamp': a syllable past its line's last break stays on the last line
  // rather than vanishing from the ticker.
  const lineOfIn = (breaks: number[]) => {
    const lineOf = syllableLineMapper(breaks, { pastEnd: 'clamp' });
    return (sourceIndex: number) => lineOf(sourceIndex)!;
  };
  const mainLineOf = lineOfIn(lyricLineBreaks);
  const passLineOf = new Map([...passLineBreaks].map(([line, breaks]) => [line, lineOfIn(breaks)]));
  const lineOf = (s: T) => (s.line === undefined ? mainLineOf : (passLineOf.get(s.line) ?? (() => 0)))(s.sourceIndex);
  const lines: T[][] = [];
  let prev: T | undefined;
  for (const syllable of placed) {
    if (!prev || lineOf(syllable) !== lineOf(prev) || startsNewLyricRun(prev, syllable)) lines.push([]);
    lines[lines.length - 1].push(syllable);
    prev = syllable;
  }
  return lines;
}

/** Regroups the flat syllable stream into lines using lyricLineBreaks (syllable-count-per-line, datamodel.md) — matches .lrc's line boundaries. */
export function groupIntoLines(syllables: Syllable[], lyricLineBreaks: number[]): Syllable[][] {
  const lines: Syllable[][] = [];
  let cursor = 0;
  for (const count of lyricLineBreaks) {
    lines.push(syllables.slice(cursor, cursor + count));
    cursor += count;
  }
  return lines;
}
