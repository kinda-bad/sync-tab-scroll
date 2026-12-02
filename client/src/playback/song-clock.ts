import { TICKS_PER_QUARTER_NOTE, ticksToMs } from './tempo-lookup';

/**
 * One time axis for the loaded song (progress-strip-times-and-seek, ui.md
 * Position strip): MIDI ticks, as on the wire, to milliseconds from the
 * score's first beat, and back. The synth and the recording each give one.
 */
export interface SongClock {
  /** The song's length in ms, from tick 0. */
  lengthMs: number;
  /** Ms from tick 0 at a tick, clamped to [0, lengthMs]. */
  tickToMs(tick: number): number;
  /** The tick at a time, clamped to the song. */
  msToTick(ms: number): number;
}

/** A tempo taking effect at a tick of the playback timeline. */
export interface TempoChange {
  tick: number;
  /** Beats (quarter notes) per minute. */
  tempo: number;
}

/**
 * What `synthClock` reads off alphaTab's `api.tickCache` (MidiTickLookup):
 * each played pass of a bar, in playback order with repeats expanded, and
 * its tempo changes at absolute ticks (`MasterBarTickLookup.tempoChanges`,
 * Principle V).
 */
export interface TempoLookup {
  masterBars: readonly { start: number; end: number; tempoChanges: readonly TempoChange[] }[];
}

/** A point on a piecewise-linear map between two increasing axes. */
interface Breakpoint {
  a: number;
  b: number;
}

/** Linear interpolation over increasing breakpoints, extrapolating from the end segments, as alphaTab's sync-point maps do. */
function interpolate(points: readonly Breakpoint[], x: number, from: 'a' | 'b', to: 'a' | 'b'): number {
  if (points.length === 1) return points[0][to] + (x - points[0][from]);
  let i = 0;
  while (i + 2 < points.length && points[i + 1][from] <= x) i++;
  const p = points[i];
  const q = points[i + 1];
  const span = q[from] - p[from];
  return span === 0 ? p[to] : p[to] + ((x - p[from]) / span) * (q[to] - p[to]);
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

/**
 * The synth's clock: exact tick ↔ ms from the tick cache's tempo changes,
 * which (unlike `tempo-lookup.ts`'s written-order walk) follow repeats and
 * mid-bar changes. 120 bpm until the first change, alphaTab's default.
 */
export function synthClock(lookup: TempoLookup): SongClock {
  const endTick = lookup.masterBars.length > 0 ? lookup.masterBars[lookup.masterBars.length - 1].end : 0;
  // One segment per tempo change: where it starts (tick and ms) and its bpm.
  const segs: { tick: number; ms: number; bpm: number }[] = [{ tick: 0, ms: 0, bpm: 120 }];
  for (const c of lookup.masterBars.flatMap((m) => m.tempoChanges)) {
    if (c.tempo <= 0 || c.tick >= endTick) continue;
    const prev = segs[segs.length - 1];
    const seg = { tick: c.tick, ms: prev.ms + ticksToMs(c.tick - prev.tick, prev.bpm), bpm: c.tempo };
    if (c.tick <= prev.tick) segs[segs.length - 1] = { ...seg, tick: prev.tick, ms: prev.ms };
    else segs.push(seg);
  }
  const lastSeg = segs[segs.length - 1];
  const lengthMs = lastSeg.ms + ticksToMs(endTick - lastSeg.tick, lastSeg.bpm);
  const segAt = (key: 'tick' | 'ms', x: number) => {
    let s = segs[0];
    for (const seg of segs) {
      if (seg[key] > x) break;
      s = seg;
    }
    return s;
  };
  return {
    lengthMs,
    tickToMs: (tick) => {
      const t = clamp(tick, 0, endTick);
      const s = segAt('tick', t);
      return s.ms + ticksToMs(t - s.tick, s.bpm);
    },
    msToTick: (ms) => {
      const m = clamp(ms, 0, lengthMs);
      const s = segAt('ms', m);
      return clamp(s.tick + ((m - s.ms) * s.bpm * TICKS_PER_QUARTER_NOTE) / 60000, 0, endTick);
    },
  };
}

/**
 * What `recordingClock` reads off alphaTab's sync points
 * (`MidiFileGenerator.generateSyncPoints(score)`, `BackingTrackSyncPoint`):
 * the synth's ms and the recording's ms at each point.
 */
export interface RecordingSyncPoint {
  synthTime: number;
  syncTime: number;
}

/**
 * The recording's clock (ui.md Position strip: times follow the recording):
 * the same mapping alphaTab applies to seek the backing track
 * (`mainTimePositionToBackingTrack`). A tick goes to synth ms through the
 * synth clock, then linearly in synth time between sync points to recording
 * ms; past the last point the rest of the synth's length is stretched over
 * the rest of the recording. 0:00 is tick 0: the recording's time at tick 0
 * is subtracted, so a lead-in before the first beat isn't counted. The
 * length is the recording's time at the song's last tick: alphaTab's
 * `generateSyncPoints` always ends with a point at the last tick, so audio
 * after the last bar isn't counted either. The tail rule only applies to
 * sync points that stop short of the end.
 */
export function recordingClock(synth: SongClock, syncPoints: readonly RecordingSyncPoint[], recordingLengthMs: number): SongClock {
  if (syncPoints.length === 0) return synth;
  // a = synth ms, b = recording ms; the synth's end maps to the recording's end.
  const points: Breakpoint[] = syncPoints.map((p) => ({ a: p.synthTime, b: p.syncTime }));
  const last = points[points.length - 1];
  if (synth.lengthMs > last.a) points.push({ a: synth.lengthMs, b: recordingLengthMs });
  const raw = (synthMs: number) => interpolate(points, synthMs, 'a', 'b');
  const offset = raw(0);
  const lengthMs = Math.max(0, raw(synth.lengthMs) - offset);
  return {
    lengthMs,
    tickToMs: (tick) => clamp(raw(synth.tickToMs(tick)) - offset, 0, lengthMs),
    msToTick: (ms) => synth.msToTick(interpolate(points, clamp(ms, 0, lengthMs) + offset, 'b', 'a')),
  };
}

/** `m:ss`, rounded down (ui.md Position strip). */
export function formatSongTime(ms: number): string {
  const total = Math.floor(Math.max(0, ms) / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
