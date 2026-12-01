import { describe, expect, it } from 'vitest';
import * as at from '@coderline/alphatab';
import { barAtTick, barEndTick, barOfBeat, barStartTick, barTickMapFromLookup, barTickMapFromScore, type BarTickMap } from './bar-tick';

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
  it('reads alphaTab’s playback-order lookup', () => {
    const lookup = {
      masterBars: [
        { masterBar: { index: 0 }, start: 0, end: BAR },
        { masterBar: { index: 0 }, start: BAR, end: 2 * BAR },
      ],
    } as unknown as at.midi.MidiTickLookup;
    expect(barTickMapFromLookup(lookup)).toEqual({ plays: [{ bar: 1, start: 0, end: BAR }, { bar: 1, start: BAR, end: 2 * BAR }] });
  });

  it('falls back to written bar starts before the MIDI exists', () => {
    const score = {
      masterBars: [0, 1].map((i) => ({ index: i, start: i * BAR, calculateDuration: () => BAR })),
    } as unknown as at.model.Score;
    expect(barTickMapFromScore(score)).toEqual({ plays: [{ bar: 1, start: 0, end: BAR }, { bar: 2, start: BAR, end: 2 * BAR }] });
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
