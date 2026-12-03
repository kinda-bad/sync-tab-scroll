import { describe, expect, it } from 'vitest';
import { formatSongTime, recordingClock, synthClock, type TempoLookup } from './song-clock';

const Q = 960; // ticks per quarter note
const BAR = 4 * Q; // a 4/4 bar

/** A lookup of `bars` 4/4 bars, with tempo changes given as [tick, bpm]. */
function lookup(bars: number, changes: [number, number][]): TempoLookup {
  return {
    masterBars: Array.from({ length: bars }, (_, i) => ({
      start: i * BAR,
      end: (i + 1) * BAR,
      tempoChanges: changes.filter(([t]) => t >= i * BAR && t < (i + 1) * BAR).map(([tick, tempo]) => ({ tick, tempo })),
    })),
  };
}

describe('synthClock', () => {
  it('maps ticks to ms at a constant tempo', () => {
    const clock = synthClock(lookup(4, [[0, 120]]));
    // 120 bpm: a quarter is 500ms, a 4/4 bar 2s.
    expect(clock.tickToMs(Q)).toBe(500);
    expect(clock.tickToMs(BAR)).toBe(2000);
    expect(clock.lengthMs).toBe(8000);
  });

  it('follows a mid-bar tempo change', () => {
    // Bar 1 at 120 bpm until beat 3, then 60 bpm.
    const clock = synthClock(lookup(2, [[0, 120], [2 * Q, 60]]));
    expect(clock.tickToMs(2 * Q)).toBe(1000);
    expect(clock.tickToMs(3 * Q)).toBe(2000);
    expect(clock.tickToMs(BAR)).toBe(3000);
    // Bar 2 stays at 60 bpm: 4s.
    expect(clock.lengthMs).toBe(7000);
  });

  it('runs through a repeated section in playback order (ticks keep rising)', () => {
    // Playback order: bar 1, bar 2, bar 2 again (a repeat), bar 3. The tick
    // cache lists each pass with its own absolute ticks; the repeat's pass
    // carries the tempo it plays at.
    const repeated: TempoLookup = {
      masterBars: [
        { start: 0, end: BAR, tempoChanges: [{ tick: 0, tempo: 120 }] },
        { start: BAR, end: 2 * BAR, tempoChanges: [{ tick: BAR, tempo: 120 }] },
        { start: 2 * BAR, end: 3 * BAR, tempoChanges: [{ tick: 2 * BAR, tempo: 60 }] },
        { start: 3 * BAR, end: 4 * BAR, tempoChanges: [{ tick: 3 * BAR, tempo: 60 }] },
      ],
    };
    const clock = synthClock(repeated);
    expect(clock.tickToMs(2 * BAR)).toBe(4000);
    expect(clock.tickToMs(3 * BAR)).toBe(8000);
    expect(clock.lengthMs).toBe(12000);
  });

  it('inverts tickToMs and clamps outside the song', () => {
    const clock = synthClock(lookup(2, [[0, 120], [2 * Q, 60]]));
    for (const t of [0, 100, Q, 2 * Q, 2 * Q + 7, BAR + 333]) expect(clock.msToTick(clock.tickToMs(t))).toBeCloseTo(t, 6);
    expect(clock.tickToMs(-50)).toBe(0);
    expect(clock.tickToMs(10 * BAR)).toBe(clock.lengthMs);
    expect(clock.msToTick(-1)).toBe(0);
    expect(clock.msToTick(1e9)).toBe(2 * BAR);
  });

  it('defaults to 120 bpm with no tempo changes at all', () => {
    expect(synthClock(lookup(1, [])).lengthMs).toBe(2000);
  });
});

describe('recordingClock', () => {
  // A synth at 120 bpm, 4 bars (8s).
  const synth = synthClock(lookup(4, [[0, 120]]));

  it('interpolates between sync points in synth time', () => {
    // The recording plays bar 1 in 2s, bar 2 in 3s (it drags), then keeps
    // its last segment's ratio up to its end.
    const clock = recordingClock(
      synth,
      [
        { synthTime: 0, syncTime: 0 },
        { synthTime: 2000, syncTime: 2000 },
        { synthTime: 4000, syncTime: 5000 },
      ],
      9000,
    );
    expect(clock.tickToMs(BAR)).toBe(2000);
    expect(clock.tickToMs(BAR + 2 * Q)).toBe(3500);
    expect(clock.tickToMs(2 * BAR)).toBe(5000);
    expect(clock.lengthMs).toBe(9000);
  });

  it('scales the tail past the last sync point from the synth end to the recording end', () => {
    // Last point at synth 4000 / recording 5000; synth ends at 8000, the
    // recording at 13000: the remaining 4000 synth ms span 8000 recording ms.
    const clock = recordingClock(
      synth,
      [
        { synthTime: 0, syncTime: 0 },
        { synthTime: 4000, syncTime: 5000 },
      ],
      13000,
    );
    expect(clock.tickToMs(3 * BAR)).toBe(9000);
    expect(clock.tickToMs(4 * BAR)).toBe(13000);
  });

  it('puts 0:00 at tick 0, not counting a lead-in', () => {
    // The first beat is 4s into the recording.
    const clock = recordingClock(
      synth,
      [
        { synthTime: 0, syncTime: 4000 },
        { synthTime: 2000, syncTime: 6000 },
      ],
      14000,
    );
    expect(clock.tickToMs(0)).toBe(0);
    expect(clock.tickToMs(BAR)).toBe(2000);
    expect(clock.lengthMs).toBe(10000);
  });

  it('inverts tickToMs', () => {
    const clock = recordingClock(
      synth,
      [
        { synthTime: 0, syncTime: 1000 },
        { synthTime: 2000, syncTime: 3000 },
        { synthTime: 4000, syncTime: 6500 },
      ],
      12000,
    );
    for (const t of [0, 300, BAR, BAR + 900, 2 * BAR, 3 * BAR + 10, 4 * BAR]) expect(clock.msToTick(clock.tickToMs(t))).toBeCloseTo(t, 6);
    expect(clock.msToTick(-5)).toBe(0);
    expect(clock.msToTick(1e9)).toBe(4 * BAR);
  });
});

describe('formatSongTime', () => {
  it('formats m:ss, rounding down', () => {
    expect(formatSongTime(0)).toBe('0:00');
    expect(formatSongTime(59_900)).toBe('0:59');
    expect(formatSongTime(61_000)).toBe('1:01');
    expect(formatSongTime(600_000)).toBe('10:00');
    expect(formatSongTime(-20)).toBe('0:00');
  });
});
