/**
 * Index of the last item whose position is at or before `position`, or -1
 * when none is: the active syllable, line, measure or band anchor for a
 * playback position. `items` must be sorted by position. Binary search, so
 * the per-frame and per-position-event callers stay cheap on long songs.
 */
export function lastIndexAtOrBefore<T>(items: readonly T[], positionOf: (item: T) => number, position: number): number {
  let lo = -1;
  let hi = items.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (positionOf(items[mid]) <= position) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}
