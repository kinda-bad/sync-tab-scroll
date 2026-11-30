/**
 * Pure layout math for the horizontal view's lyrics band (ui.md Playback
 * View, "Horizontal view"; feature horizontal-scroll-view). Items (syllables
 * by playback tick, or `.lrc` lines by ms) sit on one line at
 * `position × scale`, pushed right only as far as needed so no text
 * overlaps the item before it. The band then moves by a piecewise-linear
 * map through every item's (position, x) anchor, so each item still reaches
 * the playhead exactly at its own position, and the band never jumps.
 */
import { lastIndexAtOrBefore } from './last-index-at-or-before';

export interface BandAnchor {
  /** Position on the playback timeline (a tick or ms, the caller's unit). */
  at: number;
  /** Left edge of the item's text in band pixels. */
  x: number;
}

/**
 * Left edge (band px) of each item, in order. `items` must be sorted by `at`.
 * An item's own `gap` (a bar marker's 0, so the word at its tick shares its
 * x) replaces `gapPx` after it.
 */
export function layoutBandItems(items: { at: number; width: number; gap?: number }[], pxPerUnit: number, gapPx: number): number[] {
  const xs: number[] = [];
  let minX = -Infinity;
  for (const item of items) {
    const x = Math.max(item.at * pxPerUnit, minX);
    xs.push(x);
    minX = x + item.width + (item.gap ?? gapPx);
  }
  return xs;
}

/**
 * A layout position for each playback position, in which every wordless bar
 * longer than `capUnits` is shortened to it (the paged view's Smooth ticker:
 * a break takes a short stretch of the band, so the words after it come into
 * view). Within a shortened bar the position scales evenly; everything after
 * it moves back by what the bar lost. The last bar has no end, so it is left
 * alone. `measures` are in playback order; `wordless[i]` says measure i
 * starts no item.
 */
export function compressWordlessBars(measures: { tick: number }[], wordless: boolean[], capUnits: number): (at: number) => number {
  // Each shortened bar: its start, end, and what earlier bars had lost by its start.
  const shortened: { start: number; end: number; lostBefore: number }[] = [];
  let lost = 0;
  for (let i = 0; i + 1 < measures.length; i++) {
    const start = measures[i].tick;
    const end = measures[i + 1].tick;
    if (!wordless[i] || end - start <= capUnits) continue;
    shortened.push({ start, end, lostBefore: lost });
    lost += end - start - capUnits;
  }
  return (at) => {
    const i = lastIndexAtOrBefore(shortened, (bar) => bar.start, at);
    if (i < 0) return at;
    const bar = shortened[i];
    if (at >= bar.end) return at - bar.lostBefore - (bar.end - bar.start - capUnits);
    return bar.start - bar.lostBefore + ((at - bar.start) * capUnits) / (bar.end - bar.start);
  };
}

/** Band x for a playback position, through the anchors (sorted by `at`, x non-decreasing). */
export function xAtPosition(anchors: BandAnchor[], at: number, pxPerUnit: number): number {
  if (anchors.length === 0) return at * pxPerUnit;
  const first = anchors[0];
  if (at <= first.at) return first.x - (first.at - at) * pxPerUnit;
  const last = anchors[anchors.length - 1];
  if (at >= last.at) return last.x + (at - last.at) * pxPerUnit;
  // Last anchor at or before `at`, then the next one after it.
  const lo = lastIndexAtOrBefore(anchors, (anchor) => anchor.at, at);
  const a = anchors[lo];
  const b = anchors[lo + 1];
  if (b.at === a.at) return b.x;
  return a.x + ((b.x - a.x) * (at - a.at)) / (b.at - a.at);
}
