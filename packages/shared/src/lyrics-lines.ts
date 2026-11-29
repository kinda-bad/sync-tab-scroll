/**
 * Maps a written-stream syllable index to its display line, given the song's
 * per-line syllable counts (`lyricLineBreaks`, or a per-pass line's
 * `lineBreaks` — datamodel.md). Shared by the pipeline's `.lrc` writer and the
 * client's ticker line grouping (constitution Principle VI), so the two agree
 * on every index inside the breaks. A zero-count line owns no syllables.
 *
 * `pastEnd` says what an index at or past the breaks' total gets, and each
 * caller picks it explicitly:
 * - `'drop'` — no line (`undefined`). The `.lrc` writer uses this: a syllable
 *   outside every line has no line text to write.
 * - `'clamp'` — the last line (line 0 when `breaks` is empty). The client's
 *   ticker uses this so a syllable is never hidden from the overlay.
 */
export function syllableLineMapper(breaks: number[], { pastEnd }: { pastEnd: 'drop' | 'clamp' }): (sourceIndex: number) => number | undefined {
  const lineOf: number[] = [];
  breaks.forEach((count, line) => {
    for (let i = 0; i < count; i++) lineOf.push(line);
  });
  const lastLine = Math.max(breaks.length - 1, 0);
  return (sourceIndex) => lineOf[sourceIndex] ?? (pastEnd === 'clamp' ? lastLine : undefined);
}
