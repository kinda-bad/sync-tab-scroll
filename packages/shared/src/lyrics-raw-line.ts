import * as at from '@coderline/alphatab';
import { dispatchLyrics, type DispatchBeat } from './lyrics-dispatch.js';
import type { Syllable } from './lyrics-walk.js';

/**
 * GP-semantics syllable walk over a raw, un-dispatched lyric line (feedback
 * F001; datamodel.md `lyricsRawLine`). The one implementation behind the
 * pipeline's `extractSyllablesFromRawLine` (`.lrc` generation) and the
 * client's `walkLyricBeatsFromRawLine` (live overlay), so the `.lrc` and the
 * overlay place syllables identically (constitution Principle VI).
 *
 * The line is chunked by alphaTab's own `at.model.Lyrics` chunker (never
 * reimplemented) and the chunks are placed by `dispatchLyrics` on the track's
 * first-voice beats: rests, tie destinations, grace beats and shift-slide
 * origins are skipped for non-empty chunks; a whitespace-only `+` hold chunk
 * consumes one singable beat emitting nothing; an empty chunk burns the very
 * next beat of any kind. This replaces the per-beat `beat.lyrics` that
 * alphaTab's divergent `applyLyrics` produced at score load. Tick source is
 * `beat.absolutePlaybackStart`, as in `walkSyllables`.
 *
 * Dispatch starts at the first beat of `startBar` (0-based, the line's GPIF
 * `<Offset>`), as Guitar Pro and alphaTab's `applyLyrics` start a line there;
 * a per-pass line (feature per-pass-lyrics) usually starts mid-song.
 */
export function walkSyllablesFromRawLine(score: at.model.Score, trackIndex: number, rawLine: string, startBar = 0): Syllable[] {
  const lyrics = new at.model.Lyrics();
  lyrics.text = rawLine;
  (lyrics as any).finish(false);
  const chunks: string[] = (lyrics as any).chunks;

  const beats: DispatchBeat[] = [];
  for (const staff of score.tracks[trackIndex].staves) {
    for (const bar of staff.bars) {
      if (bar.index < startBar) continue;
      for (const beat of bar.voices[0].beats) {
        beats.push({
          tickPosition: beat.absolutePlaybackStart,
          isRest: beat.isRest,
          isTieDestination: beat.notes?.some((n) => n.isTieDestination) ?? false,
          isGrace: beat.graceType !== at.model.GraceType.None,
          isShiftSlideOrigin: beat.notes?.some((n) => n.slideOutType === at.model.SlideOutType.Shift) ?? false,
        });
      }
    }
  }
  return dispatchLyrics(chunks, beats);
}
