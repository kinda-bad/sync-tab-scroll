import { describe, expect, it } from 'vitest';
import type * as at from '@coderline/alphatab';
import { TICKS_PER_QUARTER_NOTE, localTempoAtTick } from './tempo-lookup';
import { barTickMapFromLookup, barTickMapFromScore } from './bar-tick';
import { beatAtTick, beatDurationMs, countInAt } from './beat-clock';
import { positionLabel } from './strip-position';
import { PICKUP_AND_REPEAT_TEX, engineCountIn, metronomeClicks, scoreFromTex } from '../test-harness/test-score';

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

});

describe('repeats beyond the simple case', () => {
  const FOUR = '0.4.4 2.4.4 3.4.4 5.4.4';
  const BAR = 4 * Q;

  // Bar 1, then a first ending (bars 2–3) and a second ending (bar 4), then bar 5.
  // Playback: 1 @0, 2 @3840, 3 @7680, 1 @11520, 4 @15360, 5 @19200 (ends 23040).
  const ALTERNATE_ENDINGS_TEX = `\\tempo 120 . \\ro ${FOUR} | \\ae 1 ${FOUR} | \\rc 2 \\ae 1 ${FOUR} | \\ae 2 ${FOUR} | ${FOUR}`;
  // Bar 1 three times: with bars 2–3 as the ending of passes 1 and 2, and bar 4 as the third's.
  // Playback: 1 @0, 2, 3, 1 @11520, 2, 3, 1 @23040, 4 @26880, 5 @30720 (ends 34560).
  const THREE_PASS_ENDINGS_TEX = `\\tempo 120 . \\ro ${FOUR} | \\ae (1 2) ${FOUR} | \\rc 3 \\ae (1 2) ${FOUR} | \\ae 3 ${FOUR} | ${FOUR}`;
  // Bars 2–3 played three times between bars 1 and 4.
  // Playback: 1 @0, 2 @3840, 3 @7680, 2 @11520, 3 @15360, 2 @19200, 3 @23040, 4 @26880 (ends 30720).
  const THREE_TIMES_TEX = `\\tempo 120 . ${FOUR} | \\ro ${FOUR} | \\rc 3 ${FOUR} | ${FOUR}`;
  // A one-beat pickup in 4/4, then 6/8, 2/4 and 5/4 bars played twice, then a 4/4 bar.
  // Playback: 1 @0, 2 @960, 3 @3840, 4 @5760, 2 @10560, 3 @13440, 4 @15360, 5 @20160 (ends 24000).
  const MIXED_METER_REPEAT_TEX = `\\tempo 120 . \\ac 0.4.8 0.4.8 | \\ro \\ts 6 8 0.4.8 0.4.8 0.4.8 0.4.8 0.4.8 0.4.8 | \\ts 2 4 0.4.4 2.4.4 | \\rc 2 \\ts 5 4 0.4.4 2.4.4 3.4.4 5.4.4 0.4.4 | \\ts 4 4 ${FOUR}`;

  /** The widget's and the strip's reading of a tick, side by side. */
  const read = (tex: string, tick: number) => {
    const map = barTickMapFromLookup(scoreFromTex(tex).lookup);
    return { widget: beatAtTick(map, tick), strip: positionLabel(map, tick) };
  };

  it('plays a first ending on pass 1 and the second ending on pass 2', () => {
    const { lookup } = scoreFromTex(ALTERNATE_ENDINGS_TEX);
    expect(lookup.masterBars.map((m) => [m.masterBar.index + 1, m.start])).toEqual([[1, 0], [2, BAR], [3, 2 * BAR], [1, 3 * BAR], [4, 4 * BAR], [5, 5 * BAR]]);
    // First ending, bar 3 beat 2: played once.
    expect(read(ALTERNATE_ENDINGS_TEX, 2 * BAR + Q)).toEqual({ widget: { barNumber: 3, beatInBar: 2, beatCount: 4 }, strip: { bar: 3, beat: 2, pass: 1, passes: 1 } });
    // Back to bar 1 for its second pass, beat 3.
    expect(read(ALTERNATE_ENDINGS_TEX, 3 * BAR + 2 * Q)).toEqual({ widget: { barNumber: 1, beatInBar: 3, beatCount: 4 }, strip: { bar: 1, beat: 3, pass: 2, passes: 2 } });
    // The second pass skips bars 2–3 and lands on the second ending, bar 4.
    expect(read(ALTERNATE_ENDINGS_TEX, 4 * BAR)).toEqual({ widget: { barNumber: 4, beatInBar: 1, beatCount: 4 }, strip: { bar: 4, beat: 1, pass: 1, passes: 1 } });
    expect(read(ALTERNATE_ENDINGS_TEX, 5 * BAR + 3 * Q)).toEqual({ widget: { barNumber: 5, beatInBar: 4, beatCount: 4 }, strip: { bar: 5, beat: 4, pass: 1, passes: 1 } });
  });

  it('plays an ending shared by passes 1 and 2, then the third pass’s ending', () => {
    const { lookup } = scoreFromTex(THREE_PASS_ENDINGS_TEX);
    expect(lookup.masterBars.map((m) => m.masterBar.index + 1)).toEqual([1, 2, 3, 1, 2, 3, 1, 4, 5]);
    expect(read(THREE_PASS_ENDINGS_TEX, 4 * BAR + Q)).toEqual({ widget: { barNumber: 2, beatInBar: 2, beatCount: 4 }, strip: { bar: 2, beat: 2, pass: 2, passes: 2 } });
    expect(read(THREE_PASS_ENDINGS_TEX, 6 * BAR + 3 * Q)).toEqual({ widget: { barNumber: 1, beatInBar: 4, beatCount: 4 }, strip: { bar: 1, beat: 4, pass: 3, passes: 3 } });
    expect(read(THREE_PASS_ENDINGS_TEX, 7 * BAR)).toEqual({ widget: { barNumber: 4, beatInBar: 1, beatCount: 4 }, strip: { bar: 4, beat: 1, pass: 1, passes: 1 } });
  });

  it('names each of three passes of a repeat', () => {
    const { lookup } = scoreFromTex(THREE_TIMES_TEX);
    expect(lookup.masterBars.map((m) => [m.masterBar.index + 1, m.start])).toEqual([[1, 0], [2, BAR], [3, 2 * BAR], [2, 3 * BAR], [3, 4 * BAR], [2, 5 * BAR], [3, 6 * BAR], [4, 7 * BAR]]);
    expect(read(THREE_TIMES_TEX, BAR + Q)).toEqual({ widget: { barNumber: 2, beatInBar: 2, beatCount: 4 }, strip: { bar: 2, beat: 2, pass: 1, passes: 3 } });
    expect(read(THREE_TIMES_TEX, 3 * BAR + Q)).toEqual({ widget: { barNumber: 2, beatInBar: 2, beatCount: 4 }, strip: { bar: 2, beat: 2, pass: 2, passes: 3 } });
    expect(read(THREE_TIMES_TEX, 6 * BAR + 3 * Q)).toEqual({ widget: { barNumber: 3, beatInBar: 4, beatCount: 4 }, strip: { bar: 3, beat: 4, pass: 3, passes: 3 } });
    expect(read(THREE_TIMES_TEX, 7 * BAR)).toEqual({ widget: { barNumber: 4, beatInBar: 1, beatCount: 4 }, strip: { bar: 4, beat: 1, pass: 1, passes: 1 } });
  });

  it('counts each bar of a repeat by its own meter on both passes', () => {
    const { score, lookup } = scoreFromTex(MIXED_METER_REPEAT_TEX);
    const map = barTickMapFromLookup(lookup);
    expect(lookup.masterBars.map((m) => [m.masterBar.index + 1, m.start])).toEqual([[1, 0], [2, 960], [3, 3840], [4, 5760], [2, 10560], [3, 13440], [4, 15360], [5, 20160]]);
    expect(read(MIXED_METER_REPEAT_TEX, 0)).toEqual({ widget: { barNumber: 1, beatInBar: 4, beatCount: 4 }, strip: { bar: 1, beat: 4, pass: 1, passes: 1 } });
    // 6/8: six eighth-note beats, 250ms each at 120 bpm.
    expect(read(MIXED_METER_REPEAT_TEX, 960 + 5 * 480)).toEqual({ widget: { barNumber: 2, beatInBar: 6, beatCount: 6 }, strip: { bar: 2, beat: 6, pass: 1, passes: 2 } });
    expect(read(MIXED_METER_REPEAT_TEX, 3840 + Q)).toEqual({ widget: { barNumber: 3, beatInBar: 2, beatCount: 2 }, strip: { bar: 3, beat: 2, pass: 1, passes: 2 } });
    expect(read(MIXED_METER_REPEAT_TEX, 5760 + 4 * Q)).toEqual({ widget: { barNumber: 4, beatInBar: 5, beatCount: 5 }, strip: { bar: 4, beat: 5, pass: 1, passes: 2 } });
    // Second pass.
    expect(read(MIXED_METER_REPEAT_TEX, 10560 + 3 * 480)).toEqual({ widget: { barNumber: 2, beatInBar: 4, beatCount: 6 }, strip: { bar: 2, beat: 4, pass: 2, passes: 2 } });
    expect(beatDurationMs(map, score, 10560 + 3 * 480)).toBeCloseTo(250, 5);
    expect(read(MIXED_METER_REPEAT_TEX, 13440)).toEqual({ widget: { barNumber: 3, beatInBar: 1, beatCount: 2 }, strip: { bar: 3, beat: 1, pass: 2, passes: 2 } });
    expect(beatDurationMs(map, score, 13440)).toBeCloseTo(500, 5);
    expect(read(MIXED_METER_REPEAT_TEX, 15360 + 4 * Q + 1)).toEqual({ widget: { barNumber: 4, beatInBar: 5, beatCount: 5 }, strip: { bar: 4, beat: 5, pass: 2, passes: 2 } });
    expect(read(MIXED_METER_REPEAT_TEX, 20160)).toEqual({ widget: { barNumber: 5, beatInBar: 1, beatCount: 4 }, strip: { bar: 5, beat: 1, pass: 1, passes: 1 } });
  });

  const scores: [string, string][] = [
    ['a pickup and a repeat', PICKUP_AND_REPEAT_TEX],
    ['first and second endings', ALTERNATE_ENDINGS_TEX],
    ['an ending shared by two of three passes', THREE_PASS_ENDINGS_TEX],
    ['a repeat played three times', THREE_TIMES_TEX],
    ['a repeat of bars in different meters', MIXED_METER_REPEAT_TEX],
  ];

  // Both callers read `playedBeatAt` (bar-tick.ts), so this compares that
  // lookup with itself: it says nothing about whether the bar and beat are
  // right (the tests above and the metronome-click test below do). What it
  // guards is the two callers staying on the one lookup: it fails if the
  // widget or the strip goes back to finding the beat its own way.
  it.each(scores)('keeps the widget and the position strip on one bar-and-beat lookup, at every tick step, with %s', (_what, tex) => {
    const played = barTickMapFromLookup(scoreFromTex(tex).lookup);
    const end = played.plays[played.plays.length - 1].end;
    for (let tick = -Q; tick <= end + Q; tick += 120) {
      const strip = positionLabel(played, tick)!;
      const widget = beatAtTick(played, tick);
      expect({ tick, bar: widget.barNumber, beat: widget.beatInBar }).toEqual({ tick, bar: strip.bar, beat: strip.beat });
    }
  });

  it.each(scores)('puts a beat on every metronome click alphaTab generates, with the click’s number, with %s', (_what, tex) => {
    const { lookup, midi } = scoreFromTex(tex);
    const played = barTickMapFromLookup(lookup);
    const clicks = metronomeClicks(midi);
    // The map's beats, in playback order, are exactly the engine's clicks.
    expect(played.plays.flatMap((p) => (p.beats ?? []).map((tick, k) => ({ tick, beat: (p.firstBeat ?? 1) + k })))).toEqual(clicks);
    for (const click of clicks) {
      const bar = lookup.masterBars.find((m) => click.tick >= m.start && click.tick < m.end)!.masterBar.index + 1;
      expect({ tick: click.tick, ...beatAtTick(played, click.tick) }).toMatchObject({ tick: click.tick, barNumber: bar, beatInBar: click.beat });
      expect(positionLabel(played, click.tick)).toMatchObject({ bar, beat: click.beat });
    }
  });
});

describe('beat duration after a repeat', () => {
  const BAR = '0.4.4 2.4.4 3.4.4 5.4.4';
  const CARRIED_TEMPO_TEX = `\\tempo 120 . ${BAR} | \\ro ${BAR} | \\rc 2 \\tempo 60 ${BAR} | \\tempo 90 ${BAR}`;

  it('keeps the repeat’s tempo on its second pass when the tempo changes after the repeat', () => {
    // Bars 1–2 at 120 bpm played twice, then bars 3–4 at 60 bpm.
    // Playback: 1 @0, 2 @3840, 1 @7680, 2 @11520, 3 @15360, 4 @19200.
    const { score, lookup } = scoreFromTex(`\\tempo 120 . \\ro ${BAR} | \\rc 2 ${BAR} | \\tempo 60 ${BAR} | ${BAR}`);
    const map = barTickMapFromLookup(lookup);
    expect(lookup.masterBars.map((m) => [m.masterBar.index + 1, m.start])).toEqual([[1, 0], [2, 3840], [1, 7680], [2, 11520], [3, 15360], [4, 19200]]);
    // The second pass is still at 120 bpm; in written order tick 7680 is bar 3, at 60.
    expect(beatDurationMs(map, score, 7680)).toBeCloseTo(500, 5);
    expect(beatDurationMs(map, score, 11520 + Q)).toBeCloseTo(500, 5);
    expect(beatDurationMs(map, score, 15360)).toBeCloseTo(1000, 5);
    expect(beatDurationMs(map, score, 19200 + Q)).toBeCloseTo(1000, 5);
  });

  it('follows a tempo change inside a repeat on both passes, and keeps it afterwards', () => {
    // Bar 1 at 120 bpm and bar 2 at 60, played twice, then bar 3 with no tempo of its own.
    const { score, lookup } = scoreFromTex(`\\tempo 120 . \\ro \\tempo 120 ${BAR} | \\rc 2 \\tempo 60 ${BAR} | ${BAR}`);
    const map = barTickMapFromLookup(lookup);
    expect(lookup.masterBars.map((m) => [m.masterBar.index + 1, m.start])).toEqual([[1, 0], [2, 3840], [1, 7680], [2, 11520], [3, 15360]]);
    expect([0, 3840, 7680, 11520, 15360].map((tick) => Math.round(beatDurationMs(map, score, tick)))).toEqual([500, 1000, 500, 1000, 1000]);
  });

  it('carries a tempo set late in a repeat back to the repeat’s start, as playback does', () => {
    // Bar 1 at 120, then bars 2–3 played twice with bar 3 setting 60, then bar 4 at 90. The second
    // pass of bar 2 plays at 60: not its first pass's 120, and not the 90 of written tick 11520.
    const { score, lookup } = scoreFromTex(CARRIED_TEMPO_TEX);
    const map = barTickMapFromLookup(lookup);
    expect(lookup.masterBars.map((m) => [m.masterBar.index + 1, m.start])).toEqual([[1, 0], [2, 3840], [3, 7680], [2, 11520], [3, 15360], [4, 19200]]);
    expect([0, 3840, 7680, 11520, 15360, 19200].map((tick) => Math.round(beatDurationMs(map, score, tick)))).toEqual([500, 500, 1000, 1000, 1000, 667]);
  });

  it('times a count-in on a repeat’s second pass at the tempo playing there', () => {
    // alphaTab's own player is the reference for the tempo playing at a tick.
    const after = `\\tempo 120 . \\ro ${BAR} | \\rc 2 ${BAR} | \\tempo 60 ${BAR} | ${BAR}`;
    expect(engineCountIn(after, 7680 + Q).stepMs).toBeCloseTo(500, 5);
    const afterScore = scoreFromTex(after);
    expect(countInAt(barTickMapFromLookup(afterScore.lookup), afterScore.score, 7680 + Q)).toEqual({ steps: 5, stepMs: 500 });
    const carried = scoreFromTex(CARRIED_TEMPO_TEX);
    expect(engineCountIn(CARRIED_TEMPO_TEX, 11520 + Q).stepMs).toBeCloseTo(1000, 5);
    expect(countInAt(barTickMapFromLookup(carried.lookup), carried.score, 11520 + Q)).toEqual({ steps: 5, stepMs: 1000 });
  });

  it('still reads the written bars’ tempo before the MIDI has loaded', () => {
    const { score } = scoreFromTex(`\\tempo 120 . ${BAR} | \\tempo 60 ${BAR}`);
    const map = barTickMapFromScore(score);
    expect(beatDurationMs(map, score, 0)).toBeCloseTo(500, 5);
    expect(beatDurationMs(map, score, 3840)).toBeCloseTo(1000, 5);
  });

  it('shows why: the written-order tempo walk reads a later bar at a second-pass tick', () => {
    // playback-sync.ts still converts with localTempoAtTick; this pins what it returns there.
    const { score } = scoreFromTex(`\\tempo 120 . \\ro ${BAR} | \\rc 2 ${BAR} | \\tempo 60 ${BAR} | ${BAR}`);
    expect(localTempoAtTick(score, 7680)).toBe(60);
  });
});

describe('a tempo change inside a bar', () => {
  // Bar 1 starts at 120 bpm and drops to 60 on its third beat (tick 1920); bar 2 stays at 60.
  const BAR = '0.4.4 2.4.4 3.4.4 5.4.4';
  const MID_BAR_TEMPO_TEX = `\\tempo 120 . 0.4.4 2.4.4 3.4.4 {tempo 60} 5.4.4 | ${BAR}`;
  const { score, lookup } = scoreFromTex(MID_BAR_TEMPO_TEX);
  const map = barTickMapFromLookup(lookup);

  it('is the score the ticks assume: bar 1 holds both tempos', () => {
    expect(lookup.masterBars.map((m) => [m.start, m.tempoChanges.map((c) => [c.tick, c.tempo])])).toEqual([
      [0, [[0, 120], [2 * Q, 60]]],
      [4 * Q, [[4 * Q, 60]]],
    ]);
  });

  it('times a beat at the tempo on its side of the change', () => {
    expect([0, Q, 2 * Q - 1, 2 * Q, 3 * Q, 4 * Q].map((tick) => beatDurationMs(map, score, tick))).toEqual([500, 500, 500, 1000, 1000, 1000]);
  });

  it('times a count-in at the tempo on its side of the change, as alphaTab’s player does', () => {
    // From beat 2, before the change; from beat 3, where the change is
    // written (the player still counts at the old tempo); and from beat 4, after it.
    for (const [tick, steps, stepMs] of [
      [Q, 5, 500],
      [2 * Q, 6, 500],
      [3 * Q, 7, 1000],
    ]) {
      const engine = engineCountIn(MID_BAR_TEMPO_TEX, tick);
      expect(engine.clicks).toBe(steps);
      expect(engine.stepMs).toBeCloseTo(stepMs, 5);
      expect(countInAt(map, score, tick)).toEqual({ steps, stepMs });
    }
  });
});

describe('countInAt', () => {
  // 120 bpm 4/4, then a bar at 60 bpm, then a 6/8 bar (still 60 bpm). Bar starts: 0, 3840, 7680 (ends 10560).
  const TEMPO_AND_METER_TEX = '\\tempo 120 . 0.4.4 2.4.4 3.4.4 5.4.4 | \\tempo 60 0.4.4 2.4.4 3.4.4 5.4.4 | \\ts 6 8 0.4.8 0.4.8 0.4.8 0.4.8 0.4.8 0.4.8';
  const HALF_BEAT_PICKUP_TEX = '\\tempo 120 . \\ts 4 4 \\ac 0.4.8 | 0.4.4 2.4.4 3.4.4 5.4.4';
  const LONG_PICKUP_TEX = '\\tempo 120 . \\ts 4 4 \\ac 0.4.4 2.4.4 0.4.8 | 0.4.4 2.4.4 3.4.4 5.4.4';
  const SIX_EIGHT_PICKUP_TEX = '\\tempo 120 . \\ts 6 8 \\ac 0.4.8 0.4.8 | 0.4.8 0.4.8 0.4.8 0.4.8 0.4.8 0.4.8';

  // [what, score, start tick, clicks, ms between clicks]
  const cases: [string, string, number, number, number][] = [
    ['a one-beat pickup in 4/4: a full bar and the three beats the pickup leaves out', PICKUP_AND_REPEAT_TEX, 0, 7, 500],
    ['the first beat of a 4/4 bar: one full bar', PICKUP_AND_REPEAT_TEX, Q, 4, 500],
    ['the first beat of a 3/4 bar: one full bar', PICKUP_AND_REPEAT_TEX, 4800, 3, 500],
    ['beat 3 of a 4/4 bar: a full bar and beats 1 and 2', PICKUP_AND_REPEAT_TEX, Q + 2 * Q, 6, 500],
    ['beat 2 of a 3/4 bar: a full bar and beat 1', PICKUP_AND_REPEAT_TEX, 4800 + Q, 4, 500],
    ['halfway through beat 3 of a 4/4 bar: a full bar and beats 1 to 3', PICKUP_AND_REPEAT_TEX, Q + 2 * Q + Q / 2, 7, 500],
    ['halfway through a 4/4 bar’s last beat, before a 3/4 bar: one bar of the next bar’s beats', PICKUP_AND_REPEAT_TEX, Q + 3 * Q + Q / 2, 3, 500],
    ['a pickup shorter than a beat: one full bar, as the pickup has no click of its own', HALF_BEAT_PICKUP_TEX, 0, 4, 500],
    ['a two-and-a-half-beat pickup in 4/4: a full bar and beats 1 and 2', LONG_PICKUP_TEX, 0, 6, 500],
    ['a two-eighth pickup in 6/8: a full bar and beats 1 to 4', SIX_EIGHT_PICKUP_TEX, 0, 10, 250],
    ['the first beat of a bar that changes tempo: clicks at the tempo before it', TEMPO_AND_METER_TEX, 3840, 4, 500],
    ['beat 2 of the bar that changed tempo: clicks at its tempo', TEMPO_AND_METER_TEX, 3840 + Q, 5, 1000],
    ['three quarters through the last beat before a 6/8 bar: six eighth-note clicks', TEMPO_AND_METER_TEX, 3840 + 3 * Q + (3 * Q) / 4, 6, 500],
    ['the song’s last beat: a full bar and the five beats before it', TEMPO_AND_METER_TEX, 7680 + 5 * (Q / 2), 11, 500],
    ['halfway through the song’s last beat, with no click left: one full bar', TEMPO_AND_METER_TEX, 7680 + 5 * (Q / 2) + Q / 4, 6, 500],
  ];

  it.each(cases)('counts in from %s', (_what, tex, tick, clicks, stepMs) => {
    const { score, lookup } = scoreFromTex(tex);
    // What alphaTab's player really plays, so the expectation can't drift from the engine.
    const engine = engineCountIn(tex, tick);
    expect(engine.clicks).toBe(clicks);
    expect(engine.stepMs).toBeCloseTo(stepMs, 5);
    const widget = countInAt(barTickMapFromLookup(lookup), score, tick);
    expect(widget.steps).toBe(clicks);
    expect(widget.stepMs).toBeCloseTo(stepMs, 5);
  });

  it('reads a start the engine reports a tick late as on the beat', () => {
    // alphaTab reads an assigned tickPosition back one tick on (seek-tolerance.ts).
    const { score, lookup } = scoreFromTex(PICKUP_AND_REPEAT_TEX);
    const map = barTickMapFromLookup(lookup);
    expect(countInAt(map, score, 1)).toEqual({ steps: 7, stepMs: 500 });
    expect(countInAt(map, score, Q + 1)).toEqual({ steps: 4, stepMs: 500 });
    expect(countInAt(map, score, 3 * Q + 1)).toEqual({ steps: 6, stepMs: 500 });
  });

  it('counts the same on the written bars, before the MIDI has loaded', () => {
    const { score } = scoreFromTex(PICKUP_AND_REPEAT_TEX);
    const map = barTickMapFromScore(score);
    expect(countInAt(map, score, 0)).toEqual({ steps: 7, stepMs: 500 });
    expect(countInAt(map, score, Q)).toEqual({ steps: 4, stepMs: 500 });
  });

  it('is one bar of four at a quarter note with no bars', () => {
    const { score } = scoreFromTex(PICKUP_AND_REPEAT_TEX);
    expect(countInAt({ plays: [] }, score, 0)).toEqual({ steps: 4, stepMs: 500 });
  });
});
