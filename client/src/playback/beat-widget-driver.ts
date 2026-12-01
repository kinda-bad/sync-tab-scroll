import type { AlphaTabApi } from '@coderline/alphatab';
import * as atLib from '@coderline/alphatab';
import { writable } from 'svelte/store';
import { barTickMapFromLookup, barTickMapFromScore, type BarTickMap } from './bar-tick';
import { beatAtTick, beatDurationMs, countInAt } from './beat-clock';

/** Beat state feeding the Bar's beat widget (ui.md Count-In & Metronome Beat Widget) — real beat boundaries, never a fixed-interval timer. */
export interface BeatWidgetState {
  phase: 'count-in' | 'playing' | 'idle';
  /** While playing, the 1-based beat in the bar. During the count-in, the 1-based step (click) of the countdown. */
  beatInBar: number;
  /**
   * While playing, the bar's beat count (its time-signature numerator).
   * During the count-in, how many steps the countdown has, which is more
   * than a bar when the start isn't a bar's first beat (`countInAt`); the
   * widget shows `beatCount - beatInBar + 1`, ending on 1.
   */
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
 * whole count-in (see installCountInCursorGuard's doc comment), so the
 * countdown steps are self-scheduled: one step per click the engine plays
 * (`countInAt` at the start position: a full bar from a bar's first beat,
 * more from a pickup or a start inside a bar, e.g. 7 from a one-beat pickup
 * in 4/4) at the clicks' real spacing, counting down to 1 on the last click
 * — beat-boundary-derived timing, not a naive fixed interval; the chain is
 * cancelled by the first real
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
      const { steps, stepMs } = countInAt(map, api.score, startTick);
      beatWidgetState.set({ phase: 'count-in', beatInBar: 1, beatCount: steps, barNumber: pos.barNumber, beatDurationMs: stepMs });
      cancelCountIn();
      for (let step = 2; step <= steps; step++) {
        countInTimers.push(
          setTimeout(() => {
            beatWidgetState.update((s) => (s.phase === 'count-in' ? { ...s, beatInBar: step } : s));
          }, (step - 1) * stepMs),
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
