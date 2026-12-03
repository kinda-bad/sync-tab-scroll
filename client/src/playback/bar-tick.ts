import type * as at from '@coderline/alphatab';
import { writable } from 'svelte/store';
import { synthClock, type SongClock, type TempoChange } from './song-clock';
import { TICKS_PER_QUARTER_NOTE, localTempoAtTick } from './tempo-lookup';

/**
 * One played pass of a bar on the playback timeline: a 1-based bar number
 * and the MIDI ticks it spans. A repeated bar appears once per pass.
 */
export interface BarPlay {
  bar: number;
  start: number;
  end: number;
  /**
   * Start tick of each metric beat in this pass, by the client's one rule for
   * a bar's beats, which the position strip and the beat widget both read: a
   * beat is the time signature's bottom note (a whole note divided by the
   * denominator), a bar has as many as the numerator (6/8 has six), and they
   * are laid from the bar's start, or aligned to its end in a pickup.
   * Optional so hand-built maps without beats still type; a consumer treats
   * a missing list as one beat at `start`.
   */
  beats?: number[];
  /** The 1-based beat number of `beats[0]`: 1, except in a pickup bar, whose beats are aligned to its end (a one-beat pickup in 4/4 is beat 4). */
  firstBeat?: number;
  /** How many beats the full bar has (the time signature's numerator), which a pickup's `beats` falls short of. Optional like `beats`. */
  beatCount?: number;
  /** Ticks in one beat (a whole note divided by the time signature's denominator). Optional like `beats`. */
  beatTicks?: number;
  /**
   * The tempo (bpm) through this pass, as it is played: the first entry is
   * the tempo at the pass's start and each later one a change inside it, at
   * absolute ticks. Only on a map read from alphaTab's tick cache, whose
   * tempos follow repeats; a map of the written bars has none, and a
   * consumer walks the score instead (`tempo-lookup.ts`).
   */
  tempoChanges?: readonly TempoChange[];
}

/** The loaded song's bars in playback order — what the Settings modal needs to show and take bars instead of raw ticks. */
export interface BarTickMap {
  plays: BarPlay[];
  /**
   * The song's time axis (song-clock.ts), for the position strip's times: the
   * synth's once the MIDI has loaded, the recording's in recording mode once
   * its length is known. Absent or null before the MIDI exists.
   */
  clock?: SongClock | null;
}

/**
 * The bar map of the song this device's engine has loaded, or null before
 * one has loaded (settings-menu-reorganization). The server never parses the
 * score, so bar ↔ tick conversion for the Lobby cursor and the Early stop
 * point happens on the client; the wire stays in ticks. Set by
 * playback-engine.ts (the written bars, until the MIDI loads) and then by
 * song-clock-binding.ts (playback order, with the clock); cleared by
 * playback-engine.ts when the engine is torn down.
 */
export const barTickMap = writable<BarTickMap | null>(null);

/** Reads alphaTab's own playback-order lookup (`api.tickCache.masterBars`, repeats already expanded, each pass with the tempo it is played at — Principle V). */
export function barTickMapFromLookup(lookup: at.midi.MidiTickLookup): BarTickMap {
  return {
    plays: lookup.masterBars.map((m) => ({ ...barPlay(m.masterBar, m.start, m.end), tempoChanges: m.tempoChanges.map(({ tick, tempo }) => ({ tick, tempo })) })),
    clock: synthClock(lookup),
  };
}

/** Fallback before the MIDI (and so the tick lookup) exists: written bar starts, no repeats expanded. */
export function barTickMapFromScore(score: at.model.Score): BarTickMap {
  return { plays: score.masterBars.map((mb) => barPlay(mb, mb.start, mb.start + mb.calculateDuration())), clock: null };
}

/** Ticks in a whole note. */
const WHOLE_NOTE_TICKS = 4 * TICKS_PER_QUARTER_NOTE;

type BarMeter = Pick<at.model.MasterBar, 'index' | 'timeSignatureNumerator' | 'timeSignatureDenominator' | 'isAnacrusis'>;

/** One pass of a bar with its metric beats (the rule on `BarPlay.beats`). */
function barPlay(mb: BarMeter, start: number, end: number): BarPlay {
  const count = Math.max(1, mb.timeSignatureNumerator);
  const beatTicks = WHOLE_NOTE_TICKS / Math.max(1, mb.timeSignatureDenominator);
  const fullBar = count * beatTicks;
  const origin = mb.isAnacrusis && end - start < fullBar ? end - fullBar : start;
  const beats: number[] = [];
  let firstBeat = 1;
  for (let k = 0; k < count; k++) {
    const tick = origin + k * beatTicks;
    if (tick >= end) break;
    if (tick < start) {
      firstBeat = k + 2;
      continue;
    }
    beats.push(tick);
  }
  // A pickup shorter than one beat still gets a beat to land on: its last.
  if (beats.length === 0) return { bar: mb.index + 1, start, end, beats: [start], firstBeat: count, beatCount: count, beatTicks };
  return { bar: mb.index + 1, start, end, beats, firstBeat, beatCount: count, beatTicks };
}

function firstPass(map: BarTickMap, bar: number): BarPlay | null {
  if (!Number.isInteger(bar)) return null;
  return map.plays.find((p) => p.bar === bar) ?? null;
}

/** Tick where a 1-based bar is first played (same first-pass rule as the start marker), or null for a bar not in the song. */
export function barStartTick(map: BarTickMap, bar: number): number | null {
  return firstPass(map, bar)?.start ?? null;
}

/** Tick where a 1-based bar's first pass ends, or null for a bar not in the song. */
export function barEndTick(map: BarTickMap, bar: number): number | null {
  return firstPass(map, bar)?.end ?? null;
}

/** Index in `plays` of the pass playing at a tick, clamped to the first/last pass outside the song; -1 when there are no bars. */
export function passIndexAt(map: BarTickMap, tick: number): number {
  const { plays } = map;
  if (plays.length === 0) return -1;
  const i = plays.findIndex((p) => tick >= p.start && tick < p.end);
  if (i !== -1) return i;
  return tick < plays[0].start ? 0 : plays.length - 1;
}

/** The pass's beat starts, or one beat at its start for a hand-built pass without beats. */
export function beatsOf(play: BarPlay): number[] {
  return play.beats && play.beats.length > 0 ? play.beats : [play.start];
}

/** The pass playing at a tick and the beat within it, which the position strip and the beat widget both show. */
export interface PlayedBeat {
  /** Index of the pass in `plays`. */
  index: number;
  play: BarPlay;
  /** 1-based beat within the bar. */
  beat: number;
}

/** The pass and beat at a tick, clamped to the first/last beat outside the song; null with no bars. */
export function playedBeatAt(map: BarTickMap, tick: number): PlayedBeat | null {
  const index = passIndexAt(map, tick);
  if (index === -1) return null;
  const play = map.plays[index];
  const beats = beatsOf(play);
  let k = 0;
  while (k + 1 < beats.length && beats[k + 1] <= tick) k++;
  return { index, play, beat: (play.firstBeat ?? 1) + k };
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
export function tempoAtTick(map: BarTickMap, score: at.model.Score, tick: number): number {
  const changes = map.plays[passIndexAt(map, tick)]?.tempoChanges;
  if (!changes || changes.length === 0) return localTempoAtTick(score, tick);
  let tempo = changes[0].tempo;
  for (const change of changes) if (change.tick <= tick) tempo = change.tempo;
  return tempo;
}

/** The 1-based bar playing at a tick; clamped to the first/last bar outside the song, null when there are no bars. */
export function barAtTick(map: BarTickMap, tick: number): number | null {
  return map.plays[passIndexAt(map, tick)]?.bar ?? null;
}

/** Highest bar number in the song (for the bar inputs' max), or 0 with no bars. */
export function barCount(map: BarTickMap): number {
  return map.plays.reduce((n, p) => Math.max(n, p.bar), 0);
}

/**
 * The 1-based written bar a beat belongs to — the number the bar inputs
 * take. A repeated bar is one master bar played more than once, so its
 * beats give its written number, not a pass; `barStartTick` then picks the
 * first pass. Pure, so pick mode and the progress strip share one rule.
 */
export function barOfBeat(beat: at.model.Beat): number {
  return beat.voice.bar.masterBar.index + 1;
}
