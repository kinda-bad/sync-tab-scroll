import type { BarTickMap } from './bar-tick';
import { PROGRAMMATIC_SEEK_TOLERANCE_TICKS } from './seek-tolerance';

/** What an arrow press asks for (ui.md Host controls, Arrow keys). */
export interface ArrowSeekRequest {
  direction: 'left' | 'right';
  /** Shift: step and wrap across the whole song, ignoring the markers. */
  wholeSong: boolean;
  startMarkerBar: number | null;
  earlyStopTick: number | null;
}

/** Index of the pass playing at a tick, clamped to the first/last pass. */
function passIndexAt(map: BarTickMap, tick: number): number {
  const { plays } = map;
  const i = plays.findIndex((p) => tick >= p.start && tick < p.end);
  if (i !== -1) return i;
  return tick < plays[0].start ? 0 : plays.length - 1;
}

/**
 * The tick an arrow press seeks to, by bar in playback order (each pass of a
 * repeated bar is a step), or null with no bars. The region runs from the
 * start marker's first pass (or the first pass) to the pass that sounds
 * last before the early stop (the one containing `earlyStopTick − 1`, so a
 * stop on a bar line ends on the bar before it), or the final pass;
 * `wholeSong` ignores both. Left goes to the current pass's start, or from
 * a pass's start to the previous pass's, wrapping from the region's start to
 * its last bar; Right goes to the next pass, wrapping from the last bar to
 * the start. From outside the region, Right goes to its start and Left to
 * its last bar.
 */
export function arrowSeekTarget(map: BarTickMap, tick: number, req: ArrowSeekRequest): number | null {
  const { plays } = map;
  if (plays.length === 0) return null;
  const lastIndex = plays.length - 1;

  let first = 0;
  let last = lastIndex;
  if (!req.wholeSong) {
    if (req.startMarkerBar !== null) {
      const i = plays.findIndex((p) => p.bar === req.startMarkerBar);
      if (i !== -1) first = i;
    }
    if (req.earlyStopTick !== null) last = passIndexAt(map, Math.max(0, req.earlyStopTick - 1));
    if (last < first) last = lastIndex;
  }

  let current = passIndexAt(map, tick);
  // alphaTab settles an assigned tick a little off, either side of a bar line.
  if (current < lastIndex && plays[current + 1].start - tick <= PROGRAMMATIC_SEEK_TOLERANCE_TICKS) current++;
  const atPassStart = Math.abs(tick - plays[current].start) <= PROGRAMMATIC_SEEK_TOLERANCE_TICKS;

  let target: number;
  if (current < first || current > last) target = req.direction === 'right' ? first : last;
  else if (req.direction === 'right') target = current === last ? first : current + 1;
  else if (!atPassStart) target = current;
  else target = current === first ? last : current - 1;
  return plays[target].start;
}
