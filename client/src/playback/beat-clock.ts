import type * as at from '@coderline/alphatab';
import { beatsOf, passIndexAt, playedBeatAt, type BarPlay, type BarTickMap } from './bar-tick';
import { PROGRAMMATIC_SEEK_TOLERANCE_TICKS } from './seek-tolerance';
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
 * The tempo (bpm) in force at a tick of playback. On a map from the tick
 * cache it is the tempo alphaTab plays that pass at (`BarPlay.tempoChanges`),
 * so the second pass of a repeat and the bars after it read their own
 * tempo, and a change inside a bar takes effect where it is written. On a
 * map of the written bars (before the MIDI has loaded) it is
 * `localTempoAtTick`'s written-order walk, which is right there because
 * that map's ticks are in written order too.
 */
function tempoAtTick(map: BarTickMap, score: at.model.Score, tick: number): number {
  const changes = map.plays[passIndexAt(map, tick)]?.tempoChanges;
  if (!changes || changes.length === 0) return localTempoAtTick(score, tick);
  let tempo = changes[0].tempo;
  for (const change of changes) if (change.tick <= tick) tempo = change.tempo;
  return tempo;
}

/**
 * Real duration of one beat at `tick`, in ms — the beat's tick length in
 * the bar playing there (a whole note divided by the time signature's
 * denominator, also in a pickup), timed at the tempo playing there
 * (`tempoAtTick`; the widget schedules its fill animation off this, never a
 * fixed-interval timer; ui.md). A quarter note where the map doesn't say.
 */
export function beatDurationMs(map: BarTickMap, score: at.model.Score, tick: number): number {
  const beatTicks = playedBeatAt(map, tick)?.play.beatTicks ?? TICKS_PER_QUARTER_NOTE;
  return ticksToMs(beatTicks, tempoAtTick(map, score, tick));
}

/** The count-in the engine plays before a start: how many clicks, and how far apart. */
export interface CountIn {
  /** Clicks in the count-in, which is the widget's countdown steps. */
  steps: number;
  /** Ms from one click to the next. */
  stepMs: number;
}

/** The first metronome click at or after a tick: the pass it is in and its 0-based beat in the full bar. */
function nextClickAt(map: BarTickMap, tick: number): { play: BarPlay; beatIndex: number } | null {
  for (const play of map.plays) {
    // A pickup shorter than one beat has no click: its one beat in the map only stands in for the bar.
    if (play.beatTicks !== undefined && play.end - play.start < play.beatTicks) continue;
    const k = beatsOf(play).findIndex((beat) => beat >= tick);
    if (k !== -1) return { play, beatIndex: (play.firstBeat ?? 1) - 1 + k };
  }
  return null;
}

/**
 * The count-in alphaTab plays when playback starts at `tick`, read off the
 * bar map (bar-tick.ts) so the widget's countdown has a step for every
 * click. alphaTab clicks one full bar and then the beats of the bar that
 * come before the next click of the song, so that the count-in runs into
 * the song's own clicks on the beat:
 * - at a bar's first beat, one full bar (4 in 4/4);
 * - at a pickup, a full bar and the beats the pickup leaves out (a one-beat
 *   pickup in 4/4: 4 + 3 = 7);
 * - on a later beat of a bar, a full bar and the beats before it (beat 3 of
 *   4/4: 4 + 2 = 6), and between two beats one more, the beat it is in.
 * The bar and the beat length are those of the next click, which is the
 * next bar's from inside a bar's last beat (and after a pickup shorter than
 * a beat, which has no click of its own). With no click left in the song it
 * is one bar of the bar at `tick`. A start within
 * PROGRAMMATIC_SEEK_TOLERANCE_TICKS after a beat counts as on it, since
 * alphaTab reads an assigned position back a tick late. The clicks run at
 * the tempo in force just before the start, which at the first beat of a
 * bar that changes tempo is still the old one. A map with no bars counts
 * four quarter notes.
 *
 * Checked against alphaTab's own player in beat-clock.test.ts
 * (`engineCountIn`); alphaTab 1.9's rule is `MidiFileSequencer.generateCountInMidi`.
 */
export function countInAt(map: BarTickMap, score: at.model.Score, tick: number): CountIn {
  const from = tick - PROGRAMMATIC_SEEK_TOLERANCE_TICKS;
  const click = nextClickAt(map, from);
  const play = click?.play ?? map.plays[passIndexAt(map, tick)];
  const steps = play ? beatCountOf(play) + (click?.beatIndex ?? 0) : 4;
  return { steps, stepMs: ticksToMs(play?.beatTicks ?? TICKS_PER_QUARTER_NOTE, tempoAtTick(map, score, from)) };
}
