import { describe, expect, it } from 'vitest';
import * as at from '@coderline/alphatab';
import { barAtTick, barEndTick, passIndexAt, barOfBeat, barStartTick, barTickMapFromLookup, barTickMapFromScore, type BarTickMap } from './bar-tick';

const BAR = 3840; // one 4/4 bar at 960 ticks per quarter

// Bars 1-2 repeated once, then bar 3: playback order 1, 2, 1, 2, 3.
const repeated: BarTickMap = {
  plays: [
    { bar: 1, start: 0, end: BAR },
    { bar: 2, start: BAR, end: 2 * BAR },
    { bar: 1, start: 2 * BAR, end: 3 * BAR },
    { bar: 2, start: 3 * BAR, end: 4 * BAR },
    { bar: 3, start: 4 * BAR, end: 5 * BAR },
  ],
};

describe('barStartTick / barEndTick', () => {
  it('maps a 1-based bar to its first pass, like the start marker', () => {
    expect(barStartTick(repeated, 1)).toBe(0);
    expect(barStartTick(repeated, 3)).toBe(4 * BAR);
    expect(barEndTick(repeated, 2)).toBe(2 * BAR);
    expect(barEndTick(repeated, 3)).toBe(5 * BAR);
  });

  it('returns null for a bar outside the score or not a whole number', () => {
    expect(barStartTick(repeated, 0)).toBeNull();
    expect(barStartTick(repeated, 4)).toBeNull();
    expect(barEndTick(repeated, 2.5)).toBeNull();
  });
});

describe('passIndexAt', () => {
  it('finds the pass playing at a tick, telling a repeated bar’s passes apart', () => {
    expect(passIndexAt(repeated, 5)).toBe(0);
    expect(passIndexAt(repeated, 2 * BAR)).toBe(2);
    expect(passIndexAt(repeated, 4 * BAR - 1)).toBe(3);
  });
  it('clamps outside the song to the first or last pass, and is -1 with no bars', () => {
    expect(passIndexAt(repeated, -1)).toBe(0);
    expect(passIndexAt(repeated, 99 * BAR)).toBe(4);
    expect(passIndexAt({ plays: [] }, 0)).toBe(-1);
  });
});

describe('barAtTick', () => {
  it('names the bar playing at a tick, repeats included', () => {
    expect(barAtTick(repeated, 0)).toBe(1);
    expect(barAtTick(repeated, BAR + 5)).toBe(2);
    expect(barAtTick(repeated, 2 * BAR)).toBe(1);
    expect(barAtTick(repeated, 4 * BAR)).toBe(3);
  });

  it('clamps past the end to the last bar, and before the start to the first', () => {
    expect(barAtTick(repeated, 99 * BAR)).toBe(3);
    expect(barAtTick(repeated, -1)).toBe(1);
  });

  it('returns null with no bars', () => {
    expect(barAtTick({ plays: [] }, 0)).toBeNull();
  });
});

describe('building the map', () => {
  const ts = (num: number, den: number, isAnacrusis = false) => ({ timeSignatureNumerator: num, timeSignatureDenominator: den, isAnacrusis });

  it('reads alphaTab’s playback-order lookup, with each pass’s beats and tempo and the synth clock', () => {
    const lookup = {
      masterBars: [
        { masterBar: { index: 0, ...ts(4, 4) }, start: 0, end: BAR, tempoChanges: [{ tick: 0, tempo: 120 }] },
        { masterBar: { index: 0, ...ts(4, 4) }, start: BAR, end: 2 * BAR, tempoChanges: [{ tick: BAR, tempo: 120 }] },
      ],
    } as unknown as at.midi.MidiTickLookup;
    const map = barTickMapFromLookup(lookup);
    expect(map.plays).toEqual([
      { bar: 1, start: 0, end: BAR, beats: [0, 960, 1920, 2880], firstBeat: 1, beatCount: 4, beatTicks: 960, tempoChanges: [{ tick: 0, tempo: 120 }] },
      { bar: 1, start: BAR, end: 2 * BAR, beats: [BAR, BAR + 960, BAR + 1920, BAR + 2880], firstBeat: 1, beatCount: 4, beatTicks: 960, tempoChanges: [{ tick: BAR, tempo: 120 }] },
    ]);
    expect(map.clock?.lengthMs).toBe(4000);
  });

  it('splits a bar by its numerator, one beat per bottom note', () => {
    const bar = (start: number, num: number, den: number) => ({ masterBar: { index: 0, ...ts(num, den) }, start, end: start + (num * 3840) / den, tempoChanges: [] });
    const lookup = { masterBars: [bar(0, 3, 4), bar(2880, 6, 8)] } as unknown as at.midi.MidiTickLookup;
    const [threeFour, sixEight] = barTickMapFromLookup(lookup).plays;
    expect(threeFour.beats).toEqual([0, 960, 1920]);
    // 6/8 counts six beats, as the beat widget does (plan Open Question 4).
    expect(sixEight.beats).toEqual([2880, 3360, 3840, 4320, 4800, 5280]);
    expect([threeFour.beatCount, threeFour.beatTicks, sixEight.beatCount, sixEight.beatTicks]).toEqual([3, 960, 6, 480]);
  });

  it('aligns a pickup bar’s beats to its end: a one-beat pickup in 4/4 is beat 4', () => {
    const lookup = {
      masterBars: [
        { masterBar: { index: 0, ...ts(4, 4, true) }, start: 0, end: 960, tempoChanges: [] },
        { masterBar: { index: 1, ...ts(4, 4) }, start: 960, end: 960 + BAR, tempoChanges: [] },
      ],
    } as unknown as at.midi.MidiTickLookup;
    const [pickup, bar2] = barTickMapFromLookup(lookup).plays;
    expect(pickup).toEqual({ bar: 1, start: 0, end: 960, beats: [0], firstBeat: 4, beatCount: 4, beatTicks: 960, tempoChanges: [] });
    expect(bar2.beats?.[0]).toBe(960);
  });

  it('gives a repeated bar one beat list per pass', () => {
    const pass = (start: number) => ({ masterBar: { index: 0, ...ts(2, 4) }, start, end: start + 1920, tempoChanges: [] });
    const plays = barTickMapFromLookup({ masterBars: [pass(0), pass(1920)] } as unknown as at.midi.MidiTickLookup).plays;
    expect(plays.map((p) => p.beats)).toEqual([
      [0, 960],
      [1920, 2880],
    ]);
  });

  it('falls back to written bar starts and beats before the MIDI exists, with no clock yet', () => {
    const score = {
      masterBars: [0, 1].map((i) => ({ index: i, start: i * BAR, calculateDuration: () => BAR, ...ts(4, 4) })),
    } as unknown as at.model.Score;
    const map = barTickMapFromScore(score);
    expect(map.plays).toEqual([
      { bar: 1, start: 0, end: BAR, beats: [0, 960, 1920, 2880], firstBeat: 1, beatCount: 4, beatTicks: 960 },
      { bar: 2, start: BAR, end: 2 * BAR, beats: [BAR, BAR + 960, BAR + 1920, BAR + 2880], firstBeat: 1, beatCount: 4, beatTicks: 960 },
    ]);
    expect(map.clock ?? null).toBeNull();
  });
});

describe('barOfBeat', () => {
  // A beat as alphaTab models it: beat → voice → bar → masterBar (0-based index).
  const beatInMasterBar = (index: number) => ({ voice: { bar: { masterBar: { index } } } }) as unknown as at.model.Beat;

  it('gives bar 1 for a beat in the first master bar', () => {
    expect(barOfBeat(beatInMasterBar(0))).toBe(1);
  });

  it('gives the 1-based number of any master bar', () => {
    expect(barOfBeat(beatInMasterBar(31))).toBe(32);
  });

  it('gives the written bar number, not the pass, for a beat in a repeated bar', () => {
    // A real score: bars 1-2 played twice, then bar 3 (playback order 1, 2, 1, 2, 3).
    const settings = new at.Settings();
    const importer = new at.importer.AlphaTexImporter();
    importer.initFromString('\\ro 0.4.4 2.4.4 3.4.4 5.4.4 | \\rc 2 0.4.4 2.4.4 3.4.4 5.4.4 | 0.4.4 2.4.4 3.4.4 5.4.4', settings);
    const score = importer.readScore();
    expect(score.masterBars.map((mb) => [mb.isRepeatStart, mb.repeatCount])).toEqual([[true, 0], [false, 2], [false, 0]]);
    const firstBeatOf = (bar: number) => score.tracks[0].staves[0].bars[bar - 1].voices[0].beats[0];
    // Bar 2 is played on passes 2 and 4, and bar 3 on pass 5.
    expect(barOfBeat(firstBeatOf(2))).toBe(2);
    expect(barOfBeat(firstBeatOf(3))).toBe(3);
  });
});
