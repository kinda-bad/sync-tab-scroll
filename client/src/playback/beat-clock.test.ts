import { describe, expect, it } from 'vitest';
import type * as at from '@coderline/alphatab';
import { TICKS_PER_QUARTER_NOTE } from './tempo-lookup';
import { barTickMapFromLookup, barTickMapFromScore } from './bar-tick';
import { beatAtTick, beatDurationMs } from './beat-clock';
import { positionLabel } from './strip-position';
import { PICKUP_AND_REPEAT_TEX, scoreFromTex } from './test-score';

/**
 * Fixture masterbars carry only the fields bar-tick.ts and tempo-lookup.ts
 * actually read — same "fake score" pattern as tempo-lookup.test.ts /
 * lyrics-gap-timing.test.ts. Bars are full: their length is their time
 * signature's.
 */
function fakeScore(tempo: number, bars: { numerator: number; denominator?: number; tempo?: number }[]) {
  let start = 0;
  const masterBars = bars.map((b, index) => {
    const denominator = b.denominator ?? 4;
    const durationTicks = (b.numerator * 4 * TICKS_PER_QUARTER_NOTE) / denominator;
    const bar = {
      index,
      start,
      isAnacrusis: false,
      timeSignatureNumerator: b.numerator,
      timeSignatureDenominator: denominator,
      tempoAutomations: b.tempo !== undefined ? [{ type: 0, value: b.tempo }] : [],
      calculateDuration: () => durationTicks,
    };
    start += durationTicks;
    return bar;
  });
  const score = { tempo, masterBars } as unknown as at.model.Score;
  return { score, map: barTickMapFromScore(score) };
}

const Q = TICKS_PER_QUARTER_NOTE;

describe('beatAtTick', () => {
  const fourFour = () => fakeScore(120, [{ numerator: 4 }, { numerator: 4 }]).map;

  it('counts 4/4 beats within bar 1 at a steady tempo', () => {
    const map = fourFour();
    expect(beatAtTick(map, 0)).toEqual({ barNumber: 1, beatInBar: 1, beatCount: 4 });
    expect(beatAtTick(map, Q)).toEqual({ barNumber: 1, beatInBar: 2, beatCount: 4 });
    expect(beatAtTick(map, 3 * Q + 100)).toEqual({ barNumber: 1, beatInBar: 4, beatCount: 4 });
  });

  it('rolls into bar 2 at the bar boundary', () => {
    const map = fourFour();
    expect(beatAtTick(map, 4 * Q)).toEqual({ barNumber: 2, beatInBar: 1, beatCount: 4 });
    expect(beatAtTick(map, 7 * Q + 1)).toEqual({ barNumber: 2, beatInBar: 4, beatCount: 4 });
  });

  it('counts to the actual numerator in a non-4/4 bar', () => {
    // Bar 1 is 3/4, bar 2 is 7/8.
    const { map } = fakeScore(120, [{ numerator: 3 }, { numerator: 7, denominator: 8 }]);
    expect(beatAtTick(map, 2 * Q)).toEqual({ barNumber: 1, beatInBar: 3, beatCount: 3 });
    // 7/8: each beat is an eighth (Q/2). Tick 3Q + 3*(Q/2) = start of beat 4.
    expect(beatAtTick(map, 3 * Q + 1.5 * Q)).toEqual({ barNumber: 2, beatInBar: 4, beatCount: 7 });
  });

  it('counts six eighth-note beats in 6/8', () => {
    const { map } = fakeScore(120, [{ numerator: 6, denominator: 8 }]);
    expect([0, 1, 2, 3, 4, 5].map((k) => beatAtTick(map, k * (Q / 2)))).toEqual(
      [1, 2, 3, 4, 5, 6].map((beatInBar) => ({ barNumber: 1, beatInBar, beatCount: 6 })),
    );
    expect(beatAtTick(map, 3 * Q - 1)).toEqual({ barNumber: 1, beatInBar: 6, beatCount: 6 });
  });

  it('clamps a negative (count-in region) tick to bar 1 beat 1 with bar 1 beat count', () => {
    const { map } = fakeScore(120, [{ numerator: 3 }]);
    expect(beatAtTick(map, -Q)).toEqual({ barNumber: 1, beatInBar: 1, beatCount: 3 });
  });

  it('clamps a tick past the end of the score to the last bar last beat', () => {
    expect(beatAtTick(fourFour(), 100 * Q)).toEqual({ barNumber: 2, beatInBar: 4, beatCount: 4 });
  });

  it('is bar 1 beat 1 of 4 with no bars', () => {
    expect(beatAtTick({ plays: [] }, 0)).toEqual({ barNumber: 1, beatInBar: 1, beatCount: 4 });
  });

  it('reads a hand-built pass without beats as one beat', () => {
    expect(beatAtTick({ plays: [{ bar: 3, start: 0, end: 4 * Q }] }, Q)).toEqual({ barNumber: 3, beatInBar: 1, beatCount: 1 });
  });
});

describe('beatDurationMs', () => {
  it('is the quarter-note duration in 4/4 at a steady tempo', () => {
    const { score, map } = fakeScore(120, [{ numerator: 4 }]);
    expect(beatDurationMs(map, score, 0)).toBeCloseTo(500, 5);
  });

  it('follows a mid-song tempo change via localTempoAtTick', () => {
    const { score, map } = fakeScore(120, [
      { numerator: 4, tempo: 120 },
      { numerator: 4, tempo: 60 },
    ]);
    expect(beatDurationMs(map, score, 0)).toBeCloseTo(500, 5);
    expect(beatDurationMs(map, score, 4 * Q)).toBeCloseTo(1000, 5);
  });

  it('is the bottom note’s duration in non-quarter denominators (7/8, 6/8)', () => {
    // At 120bpm a beat is an eighth note = 250ms.
    const sevenEight = fakeScore(120, [{ numerator: 7, denominator: 8 }]);
    expect(beatDurationMs(sevenEight.map, sevenEight.score, 0)).toBeCloseTo(250, 5);
    const sixEight = fakeScore(120, [{ numerator: 6, denominator: 8 }]);
    expect(beatDurationMs(sixEight.map, sixEight.score, 2 * Q)).toBeCloseTo(250, 5);
  });
});

describe('a real score with a pickup and a repeat', () => {
  const { score, lookup } = scoreFromTex(PICKUP_AND_REPEAT_TEX);
  const played = barTickMapFromLookup(lookup);
  const written = barTickMapFromScore(score);

  it('is the score the tick comments assume', () => {
    expect(score.masterBars.map((mb) => [mb.isAnacrusis, mb.calculateDuration()])).toEqual([[true, Q], [false, 4 * Q], [false, 3 * Q], [false, 4 * Q]]);
    expect(lookup.masterBars.map((m) => [m.masterBar.index + 1, m.start])).toEqual([[1, 0], [2, 960], [3, 4800], [2, 7680], [3, 11520], [4, 14400]]);
  });

  it('counts a one-beat pickup in 4/4 as beat 4 of 4, a quarter note long', () => {
    for (const map of [played, written]) {
      expect(beatAtTick(map, 0)).toEqual({ barNumber: 1, beatInBar: 4, beatCount: 4 });
      expect(beatAtTick(map, Q - 1)).toEqual({ barNumber: 1, beatInBar: 4, beatCount: 4 });
      expect(beatAtTick(map, Q)).toEqual({ barNumber: 2, beatInBar: 1, beatCount: 4 });
      expect(beatDurationMs(map, score, 0)).toBeCloseTo(500, 5);
    }
  });

  it('clamps a tick before the start to the pickup’s beat', () => {
    expect(beatAtTick(played, -Q)).toEqual({ barNumber: 1, beatInBar: 4, beatCount: 4 });
  });

  it('names the bar and beat of a repeat’s second pass', () => {
    // Second pass of bar 2 (4/4) starts at 7680, of bar 3 (3/4) at 11520.
    expect(beatAtTick(played, 7680 + Q)).toEqual({ barNumber: 2, beatInBar: 2, beatCount: 4 });
    expect(beatAtTick(played, 11520 + 2 * Q)).toEqual({ barNumber: 3, beatInBar: 3, beatCount: 3 });
    expect(beatAtTick(played, 14400)).toEqual({ barNumber: 4, beatInBar: 1, beatCount: 4 });
    expect(beatDurationMs(played, score, 11520 + 2 * Q)).toBeCloseTo(500, 5);
  });

  it('gives the bar and beat the position strip gives, at every tick step', () => {
    const end = played.plays[played.plays.length - 1].end;
    for (let tick = -Q; tick <= end + Q; tick += 120) {
      const strip = positionLabel(played, tick)!;
      const widget = beatAtTick(played, tick);
      expect({ tick, bar: widget.barNumber, beat: widget.beatInBar }).toEqual({ tick, bar: strip.bar, beat: strip.beat });
    }
  });
});
