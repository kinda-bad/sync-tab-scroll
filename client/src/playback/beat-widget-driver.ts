import type { AlphaTabApi } from '@coderline/alphatab';
import * as atLib from '@coderline/alphatab';
import { writable } from 'svelte/store';
import { barTickMapFromLookup, barTickMapFromScore, type BarTickMap } from './bar-tick';
import { beatAtTick, beatDurationMs } from './beat-clock';

/** Beat state feeding the Bar's beat widget (ui.md Count-In & Metronome Beat Widget) — real beat boundaries, never a fixed-interval timer. */
export interface BeatWidgetState {
  phase: 'count-in' | 'playing' | 'idle';
  beatInBar: number;
  beatCount: number;
  barNumber: number;
  beatDurationMs: number;
}

const IDLE_BEAT_STATE: BeatWidgetState = { phase: 'idle', beatInBar: 1, beatCount: 4, barNumber: 1, beatDurationMs: 500 };

/**
 * The beat widget's state: a narrow store of its own (constitution
 * Principle I), since it changes on every beat and would otherwise wake
 * every clientStore subscriber. Written only by `driveBeatWidget`.
 */
export const beatWidgetState = writable<BeatWidgetState>(IDLE_BEAT_STATE);

/**
 * Feeds `beatWidgetState` from the live engine (ui.md Count-In & Metronome
 * Beat Widget). Returns the disposer, which also cancels a running
 * count-in and puts the widget back to idle (constitution Principle X).
 *
 * Playback mode: each real playerPositionChanged tick maps through
 * beat-clock.ts on the engine's bar map (bar-tick.ts, the position strip's
 * bars and beats): alphaTab's playback-order tick cache once the MIDI has
 * loaded, so repeats count right, and the written bars before that. The
 * store only updates on a beat/bar change, so the widget animates exactly
 * on beat boundaries. Count-in mode: alphaTab suppresses position events for the
 * whole count-in bar (see installCountInCursorGuard's doc comment), so the
 * countdown steps are self-scheduled: a full bar of the start bar's beat
 * count (its numerator, in a pickup too) at its real beat duration
 * (beatDurationMs at the start position) — beat-boundary-derived timing,
 * not a naive fixed interval; the chain is cancelled by the first real
 * position event or a state flip away from Playing. `countIn: false`
 * (recording mode, T016) skips it: the recording's own intro is the
 * count-in, and countInVolume is forced to 0 there anyway.
 */
export function driveBeatWidget(api: AlphaTabApi, { countIn }: { countIn: boolean }): () => void {
  let countInTimers: ReturnType<typeof setTimeout>[] = [];
  const cancelCountIn = () => {
    for (const t of countInTimers) clearTimeout(t);
    countInTimers = [];
  };

  // Built from the api where it is read, and kept until the api hands out a
  // different tick cache or score, so a position event doesn't rebuild it.
  let built: { source: object; map: BarTickMap } | null = null;
  const barMap = (score: atLib.model.Score): BarTickMap => {
    const source = api.tickCache ?? score;
    if (built?.source !== source) built = { source, map: api.tickCache ? barTickMapFromLookup(api.tickCache) : barTickMapFromScore(score) };
    return built.map;
  };

  const onState = (e: atLib.synth.PlayerStateChangedEventArgs) => {
    if (countIn && e.state === atLib.synth.PlayerState.Playing && api.countInVolume > 0 && api.score) {
      const startTick = api.tickPosition;
      const map = barMap(api.score);
      const pos = beatAtTick(map, startTick);
      const stepMs = beatDurationMs(map, api.score, startTick);
      beatWidgetState.set({ phase: 'count-in', beatInBar: 1, beatCount: pos.beatCount, barNumber: pos.barNumber, beatDurationMs: stepMs });
      cancelCountIn();
      for (let beat = 2; beat <= pos.beatCount; beat++) {
        countInTimers.push(
          setTimeout(() => {
            beatWidgetState.update((s) => (s.phase === 'count-in' ? { ...s, beatInBar: beat } : s));
          }, (beat - 1) * stepMs),
        );
      }
    } else if (e.state !== atLib.synth.PlayerState.Playing) {
      cancelCountIn();
      beatWidgetState.set(IDLE_BEAT_STATE);
    }
  };

  const onPosition = (e: atLib.synth.PositionChangedEventArgs) => {
    if (e.isSeek) return; // programmatic resets/seeks aren't beat boundaries
    const score = api.score;
    if (api.playerState !== atLib.synth.PlayerState.Playing || !score) return;
    cancelCountIn();
    const map = barMap(score);
    const pos = beatAtTick(map, e.currentTick);
    beatWidgetState.update((s) =>
      s.phase === 'playing' && s.beatInBar === pos.beatInBar && s.barNumber === pos.barNumber
        ? s
        : { phase: 'playing', ...pos, beatDurationMs: beatDurationMs(map, score, e.currentTick) },
    );
  };

  api.playerStateChanged.on(onState);
  api.playerPositionChanged.on(onPosition);

  return () => {
    cancelCountIn();
    api.playerStateChanged.off(onState);
    api.playerPositionChanged.off(onPosition);
    beatWidgetState.set(IDLE_BEAT_STATE);
  };
}
