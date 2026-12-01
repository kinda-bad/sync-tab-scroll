import type * as at from '@coderline/alphatab';
import { beatsOf, playedBeatAt, type BarPlay, type BarTickMap } from './bar-tick';
import { TICKS_PER_QUARTER_NOTE, localTempoAtTick, ticksToMs } from './tempo-lookup';

/** Where a tick falls in the score's beat grid (count-in-metronome-beat-widget, ui.md). */
export interface BeatClockPosition {
  /** 1-based bar (measure) number. */
  barNumber: number;
  /** 1-based beat within the bar, 1..beatCount. */
  beatInBar: number;
  /** The bar's time-signature numerator — the count the widget counts to (never a hard-coded 4; plan Open Question 1). */
  beatCount: number;
}

/** The full bar's beat count: the numerator, or for a hand-built pass without one, the number its last beat has. */
function beatCountOf(play: BarPlay): number {
  return play.beatCount ?? (play.firstBeat ?? 1) - 1 + beatsOf(play).length;
}

/**
 * Maps a tick position to `{barNumber, beatInBar, beatCount}` on the bar
 * map (bar-tick.ts), by the same rule and the same lookup (`playedBeatAt`)
 * as the position strip: beats are the time signature's bottom note, a
 * pickup's are numbered from the bar's end (a one-beat pickup in 4/4 is
 * beat 4 of 4), and a map built from the tick cache follows repeats. Ticks
 * before the start (the count-in region — alphaTab holds position at the
 * start while the count-in bar clicks) clamp to the first bar's first beat;
 * ticks past the end clamp to the last bar's last beat. A map with no bars
 * reads as bar 1 beat 1 of 4.
 */
export function beatAtTick(map: BarTickMap, tick: number): BeatClockPosition {
  const at = playedBeatAt(map, tick);
  if (!at) return { barNumber: 1, beatInBar: 1, beatCount: 4 };
  return { barNumber: at.play.bar, beatInBar: at.beat, beatCount: beatCountOf(at.play) };
}

/**
 * Real duration of one beat at `tick`, in ms — the beat's tick length in
 * the bar playing there (a whole note divided by the time signature's
 * denominator, also in a pickup), timed at `localTempoAtTick`'s bpm (the
 * widget schedules its fill animation off this, never a fixed-interval
 * timer; ui.md). A quarter note where the map doesn't say.
 */
export function beatDurationMs(map: BarTickMap, score: at.model.Score, tick: number): number {
  const beatTicks = playedBeatAt(map, tick)?.play.beatTicks ?? TICKS_PER_QUARTER_NOTE;
  return ticksToMs(beatTicks, localTempoAtTick(score, tick));
}
