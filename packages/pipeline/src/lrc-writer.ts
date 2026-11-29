import { startsNewLyricRun, syllableLineMapper, unrollSyllables, type PassLyricLine, type PlacedSyllable, type PlaybackOrder } from '@sync-tab-scroll/shared';
import type { Syllable } from './gp-parser.js';

function formatTimestamp(ms: number): string {
  const totalSeconds = ms / 1000;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds - minutes * 60;
  return `${String(minutes).padStart(2, '0')}:${seconds.toFixed(2).padStart(5, '0')}`;
}

/** A per-pass lyric line for `buildLrc`: its written syllables (`PassLyricLine`) plus its own display lines, grouped like the song line's. */
export interface LrcPassLine extends PassLyricLine {
  lines: string[];
  lineBreaks: number[];
}

/**
 * Builds .lrc content from GP-derived lines and syllable timing. Each line's
 * end timestamp is encoded as an extra blank-content "gap" entry at the time
 * of that line's last syllable — GP syllable timing is why .lrc is generated
 * from GP rather than taken from lrclib directly (pipeline.md): it lets each
 * line carry an accurate *end* timestamp, not just a start.
 *
 * `syllables` are written-order (notation-tick) syllables; `lyricLineBreaks`
 * groups them into `lines`. They are moved onto the playback timeline with
 * the shared `unrollSyllables` (pipeline.md Repeats) before timing, so a line
 * after a repeat sign lands where it is actually played, and a line inside a
 * repeated section is written once per pass. A line entry is one run of
 * consecutive placed syllables from the same line; a run also ends where
 * playback jumps back (a repeat entirely inside one line sings it twice).
 *
 * `passLines` (feature per-pass-lyrics): the lyrics track's other lyric
 * lines. Where one replaces a pass of a repeated bar, its syllables are
 * grouped by its own `lineBreaks` and written with its own `lines` text, as
 * separate entries from the song line's (`startsNewLyricRun`).
 */
export function buildLrc(
  lines: string[],
  lyricLineBreaks: number[],
  syllables: Syllable[],
  playbackOrder: PlaybackOrder,
  tickToMs: (tick: number) => number,
  passLines: LrcPassLine[] = [],
): string {
  // A syllable past the last line break has no line text to write: 'drop'.
  const lineOfSyllableIn = (breaks: number[]) => syllableLineMapper(breaks, { pastEnd: 'drop' });
  const mainLineOf = lineOfSyllableIn(lyricLineBreaks);
  const passByLine = new Map(passLines.map((pass) => [pass.line, { lines: pass.lines, lineOf: lineOfSyllableIn(pass.lineBreaks) }]));
  const textsOf = (s: PlacedSyllable) => (s.line === undefined ? lines : passByLine.get(s.line)!.lines);
  const lineOf = (s: PlacedSyllable) => (s.line === undefined ? mainLineOf : passByLine.get(s.line)!.lineOf)(s.sourceIndex);

  const placed = unrollSyllables(syllables, playbackOrder.masterBarStarts, playbackOrder.plays, passLines);
  const out: string[] = [];
  let run: PlacedSyllable[] = [];
  // `run` only ever holds syllables that have a line (see the loop below).
  const flush = () => {
    if (run.length === 0) return;
    out.push(`[${formatTimestamp(tickToMs(run[0].tickPosition))}]${textsOf(run[0])[lineOf(run[0])!]}`);
    out.push(`[${formatTimestamp(tickToMs(run[run.length - 1].tickPosition))}]`);
    run = [];
  };

  for (const syllable of placed) {
    const line = lineOf(syllable);
    if (line === undefined) continue; // past the last line break: not part of any line
    const previous = run[run.length - 1];
    if (previous && (lineOf(previous) !== line || startsNewLyricRun(previous, syllable))) flush();
    run.push(syllable);
  }
  flush();

  return out.join('\n') + '\n';
}

/** Builds .lrc content directly from an lrclib-sourced synced-lyrics blob (fallback path — no GP timing available). */
export function passthroughLrc(syncedLyrics: string): string {
  return syncedLyrics.endsWith('\n') ? syncedLyrics : syncedLyrics + '\n';
}
