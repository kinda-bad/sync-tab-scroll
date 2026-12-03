import { describe, expect, it } from 'vitest';
import type { BarTickMap } from './bar-tick';
import { arrowSeekTarget } from './arrow-seek-target';

const BAR = 3840;

/** 4/4 passes in playback order, by 1-based bar number. */
function map(order: number[]): BarTickMap {
  return { plays: order.map((bar, i) => ({ bar, start: i * BAR, end: (i + 1) * BAR })) };
}

const song = map([1, 2, 3, 4, 5, 6]);
const none = { startMarkerBar: null, earlyStopTick: null };
const left = { direction: 'left' as const, wholeSong: false, ...none };
const right = { direction: 'right' as const, wholeSong: false, ...none };

describe('arrowSeekTarget, no markers', () => {
  it('Left mid-bar goes to the current bar’s start', () => {
    expect(arrowSeekTarget(song, 2 * BAR + 700, left)).toBe(2 * BAR);
  });
  it('Left at a bar start goes to the previous bar, within the settle tolerance', () => {
    expect(arrowSeekTarget(song, 2 * BAR, left)).toBe(BAR);
    expect(arrowSeekTarget(song, 2 * BAR + 9, left)).toBe(BAR);
    // alphaTab can also settle a tick or two short of the bar line.
    expect(arrowSeekTarget(song, 2 * BAR - 2, left)).toBe(BAR);
  });
  it('Left at the start wraps to the last bar', () => {
    expect(arrowSeekTarget(song, 0, left)).toBe(5 * BAR);
  });
  it('Right goes to the next bar, and wraps from the last bar to the start', () => {
    expect(arrowSeekTarget(song, BAR + 100, right)).toBe(2 * BAR);
    expect(arrowSeekTarget(song, 2 * BAR - 2, right)).toBe(3 * BAR);
    expect(arrowSeekTarget(song, 5 * BAR + 50, right)).toBe(0);
  });
  it('is null with no bars', () => {
    expect(arrowSeekTarget({ plays: [] }, 0, right)).toBeNull();
  });
});

describe('arrowSeekTarget, with markers', () => {
  const marked = { startMarkerBar: 2, earlyStopTick: 5 * BAR + 1000 };

  it('the start marker is the start', () => {
    expect(arrowSeekTarget(song, BAR, { ...left, startMarkerBar: 2 })).toBe(5 * BAR);
    expect(arrowSeekTarget(song, 5 * BAR, { ...right, startMarkerBar: 2 })).toBe(BAR);
  });
  it('the early stop’s bar is the last bar', () => {
    expect(arrowSeekTarget(song, 3 * BAR + 5, { ...right, earlyStopTick: 3 * BAR + 1000 })).toBe(0);
    expect(arrowSeekTarget(song, 0, { ...left, earlyStopTick: 3 * BAR + 1000 })).toBe(3 * BAR);
  });
  it('a stop exactly on a bar line ends on the bar before it', () => {
    expect(arrowSeekTarget(song, 0, { ...left, earlyStopTick: 3 * BAR })).toBe(2 * BAR);
    expect(arrowSeekTarget(song, 2 * BAR, { ...right, earlyStopTick: 3 * BAR })).toBe(0);
  });
  it('both set bound the region at both ends', () => {
    expect(arrowSeekTarget(song, BAR, { ...left, ...marked })).toBe(5 * BAR);
    expect(arrowSeekTarget(song, 5 * BAR + 10, { ...right, ...marked })).toBe(BAR);
    expect(arrowSeekTarget(song, 3 * BAR, { ...right, ...marked })).toBe(4 * BAR);
  });
  it('Shift (whole song) ignores both markers', () => {
    expect(arrowSeekTarget(song, BAR, { ...left, ...marked, wholeSong: true })).toBe(0);
    expect(arrowSeekTarget(song, 0, { ...left, ...marked, wholeSong: true })).toBe(5 * BAR);
    expect(arrowSeekTarget(song, 5 * BAR, { ...right, ...marked, wholeSong: true })).toBe(0);
  });
  it('from outside the region, Right goes to the start and Left to the last bar', () => {
    const region = { startMarkerBar: 3, earlyStopTick: 4 * BAR + 1 };
    // Before it (bar 1).
    expect(arrowSeekTarget(song, 100, { ...right, ...region })).toBe(2 * BAR);
    expect(arrowSeekTarget(song, 100, { ...left, ...region })).toBe(4 * BAR);
    // After it (bar 6).
    expect(arrowSeekTarget(song, 5 * BAR + 100, { ...right, ...region })).toBe(2 * BAR);
    expect(arrowSeekTarget(song, 5 * BAR + 100, { ...left, ...region })).toBe(4 * BAR);
  });
});

describe('arrowSeekTarget, repeats', () => {
  // Bars 2-3 repeated: playback order 1, 2, 3, 2, 3, 4.
  const repeated = map([1, 2, 3, 2, 3, 4]);

  it('steps through each pass in playback order', () => {
    expect(arrowSeekTarget(repeated, 2 * BAR, right)).toBe(3 * BAR);
    expect(arrowSeekTarget(repeated, 3 * BAR, left)).toBe(2 * BAR);
  });
  it('a start marker on a repeated bar is its first pass', () => {
    expect(arrowSeekTarget(repeated, BAR, { ...left, startMarkerBar: 2 })).toBe(5 * BAR);
  });
  it('an early stop in a repeated bar’s second pass ends there', () => {
    expect(arrowSeekTarget(repeated, 4 * BAR, { ...right, earlyStopTick: 4 * BAR + 500 })).toBe(0);
  });
});
