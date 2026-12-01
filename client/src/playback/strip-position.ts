import type { BarPlay, BarTickMap } from './bar-tick';

/** Where a tick sits in the song, as the position strip names it (ui.md Position strip). */
export interface StripPosition {
  /** 1-based bar number. */
  bar: number;
  /** 1-based beat within the bar. */
  beat: number;
  /** Which pass of a repeated bar this is (1-based). */
  pass: number;
  /** How many times the bar plays in all. */
  passes: number;
}

/** A beat the strip can seek to, and how it reads. */
export interface StripBeat extends StripPosition {
  tick: number;
}

/** The pass's beat starts, or one beat at its start for a hand-built pass without beats. */
function beatsOf(play: BarPlay): number[] {
  return play.beats && play.beats.length > 0 ? play.beats : [play.start];
}

/** 1-based pass number of `plays[index]` and its bar's total passes. */
function passOf(plays: readonly BarPlay[], index: number): { pass: number; passes: number } {
  const bar = plays[index].bar;
  let pass = 0;
  let passes = 0;
  plays.forEach((p, i) => {
    if (p.bar !== bar) return;
    passes++;
    if (i <= index) pass++;
  });
  return { pass, passes };
}

/**
 * The beat start nearest a time on the strip (ms from the song's start),
 * measured in time rather than ticks so a slow bar's beats are as easy to
 * hit as a fast bar's. Null without bars or a clock.
 */
export function nearestBeatTick(map: BarTickMap, ms: number): StripBeat | null {
  const clock = map.clock;
  if (!clock) return null;
  let best: { tick: number; index: number; k: number; dist: number } | null = null;
  map.plays.forEach((play, index) => {
    beatsOf(play).forEach((tick, k) => {
      const dist = Math.abs(clock.tickToMs(tick) - ms);
      if (!best || dist < best.dist) best = { tick, index, k, dist };
    });
  });
  if (!best) return null;
  const { tick, index, k } = best as { tick: number; index: number; k: number };
  const play = map.plays[index];
  return { tick, bar: play.bar, beat: (play.firstBeat ?? 1) + k, ...passOf(map.plays, index) };
}

/** The bar, beat and pass at a tick, clamped to the first/last beat outside the song; null with no bars. */
export function positionLabel(map: BarTickMap, tick: number): StripPosition | null {
  const { plays } = map;
  if (plays.length === 0) return null;
  let index = plays.findIndex((p) => tick >= p.start && tick < p.end);
  if (index === -1) index = tick < plays[0].start ? 0 : plays.length - 1;
  const play = plays[index];
  const beats = beatsOf(play);
  let k = 0;
  while (k + 1 < beats.length && beats[k + 1] <= tick) k++;
  return { bar: play.bar, beat: (play.firstBeat ?? 1) + k, ...passOf(plays, index) };
}

/** "bar 12 beat 3", with " (pass 2)" only for a bar that plays more than once. */
export function describePosition(p: StripPosition): string {
  return `bar ${p.bar} beat ${p.beat}${p.passes > 1 ? ` (pass ${p.pass})` : ''}`;
}
