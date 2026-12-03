import { describe, expect, it } from 'vitest';
import type { BarTickMap } from './bar-tick';
import { synthClock } from './song-clock';
import { describePosition, nearestBeatTick, positionLabel } from './strip-position';

const Q = 960;
const BAR = 4 * Q;

/** 4/4 bars in playback order (1-based bar numbers), with tempo changes as [tick, bpm]. */
function map(order: number[], changes: [number, number][] = [[0, 120]]): BarTickMap {
  const plays = order.map((bar, i) => ({ bar, start: i * BAR, end: (i + 1) * BAR, beats: [0, 1, 2, 3].map((k) => i * BAR + k * Q), firstBeat: 1 }));
  const clock = synthClock({
    masterBars: plays.map((p) => ({ start: p.start, end: p.end, tempoChanges: changes.filter(([t]) => t >= p.start && t < p.end).map(([tick, tempo]) => ({ tick, tempo })) })),
  });
  return { plays, clock };
}

describe('nearestBeatTick', () => {
  it('snaps to the beat nearest in time', () => {
    const m = map([1, 2]);
    // 120 bpm: beats every 500ms. 740ms is nearer 500 (beat 2) than 1000.
    expect(nearestBeatTick(m, 740)).toEqual({ tick: Q, bar: 1, beat: 2, pass: 1, passes: 1 });
    expect(nearestBeatTick(m, 2200)).toEqual({ tick: BAR, bar: 2, beat: 1, pass: 1, passes: 1 });
  });

  it('measures nearness in time, not ticks, across a tempo change', () => {
    // Bar 1 at 120 bpm (beat 4 starts at 1500ms, bar 2 at 2000ms), bar 2 at
    // 30 bpm (beats 2s apart). 2900ms is 900ms past bar 2's start and 1100ms
    // before its beat 2 (4000ms): bar 2 beat 1.
    const m = map([1, 2], [[0, 120], [BAR, 30]]);
    expect(nearestBeatTick(m, 2900)).toMatchObject({ bar: 2, beat: 1 });
    expect(nearestBeatTick(m, 3100)).toMatchObject({ bar: 2, beat: 2 });
  });

  it('clamps before the first beat and after the last', () => {
    const m = map([1, 2]);
    expect(nearestBeatTick(m, -100)).toMatchObject({ tick: 0, bar: 1, beat: 1 });
    expect(nearestBeatTick(m, 99_000)).toMatchObject({ tick: BAR + 3 * Q, bar: 2, beat: 4 });
  });

  it('counts passes of a repeated bar', () => {
    const m = map([1, 2, 1, 2, 3]);
    expect(nearestBeatTick(m, 4000)).toEqual({ tick: 2 * BAR, bar: 1, beat: 1, pass: 2, passes: 2 });
  });

  it('is null without a clock or bars', () => {
    expect(nearestBeatTick({ plays: map([1]).plays }, 0)).toBeNull();
    expect(nearestBeatTick({ plays: [], clock: map([1]).clock }, 0)).toBeNull();
  });

  it('treats a pass without beats as one beat at its start', () => {
    const m: BarTickMap = { plays: [{ bar: 1, start: 0, end: BAR }], clock: map([1]).clock };
    expect(nearestBeatTick(m, 1500)).toEqual({ tick: 0, bar: 1, beat: 1, pass: 1, passes: 1 });
  });
});

describe('positionLabel', () => {
  it('names the bar, beat and pass at a tick', () => {
    const m = map([1, 2, 1, 2, 3]);
    expect(positionLabel(m, 2 * BAR + 2 * Q + 10)).toEqual({ bar: 1, beat: 3, pass: 2, passes: 2 });
    expect(positionLabel(m, 4 * BAR)).toEqual({ bar: 3, beat: 1, pass: 1, passes: 1 });
  });

  it('numbers a pickup bar’s beats from its first beat', () => {
    const m: BarTickMap = { plays: [{ bar: 1, start: 0, end: Q, beats: [0], firstBeat: 4 }] };
    expect(positionLabel(m, 10)).toEqual({ bar: 1, beat: 4, pass: 1, passes: 1 });
  });

  it('clamps outside the song and is null with no bars', () => {
    const m = map([1, 2]);
    expect(positionLabel(m, -5)).toMatchObject({ bar: 1, beat: 1 });
    expect(positionLabel(m, 99 * BAR)).toMatchObject({ bar: 2, beat: 4 });
    expect(positionLabel({ plays: [] }, 0)).toBeNull();
  });
});

describe('describePosition', () => {
  it('adds the pass only for a bar that plays more than once', () => {
    expect(describePosition({ bar: 12, beat: 3, pass: 1, passes: 1 })).toBe('bar 12 beat 3');
    expect(describePosition({ bar: 12, beat: 3, pass: 2, passes: 2 })).toBe('bar 12 beat 3 (pass 2)');
  });
});
