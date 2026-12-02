import { afterEach, describe, expect, it, vi } from 'vitest';
import * as at from '@coderline/alphatab';
import { get } from 'svelte/store';
import { beatWidgetState, driveBeatWidget } from './beat-widget-driver';
import { PICKUP_AND_REPEAT_TEX, scoreFromTex } from '../test-harness/test-score';

type Handler<T> = (e: T) => void;

function emitter<T>() {
  const handlers = new Set<Handler<T>>();
  return { on: (h: Handler<T>) => void handlers.add(h), off: (h: Handler<T>) => void handlers.delete(h), emit: (e: T) => handlers.forEach((h) => h(e)), count: () => handlers.size };
}

/** The slice of AlphaTabApi the driver reads, over a real score. */
function fakeApi({ midiLoaded }: { midiLoaded: boolean }) {
  const { score, lookup } = scoreFromTex(PICKUP_AND_REPEAT_TEX);
  const playerStateChanged = emitter<{ state: at.synth.PlayerState }>();
  const playerPositionChanged = emitter<{ currentTick: number; isSeek: boolean }>();
  const api = {
    score,
    tickCache: midiLoaded ? lookup : null,
    tickPosition: 0,
    countInVolume: 0,
    playerState: at.synth.PlayerState.Paused,
    playerStateChanged,
    playerPositionChanged,
  };
  const setState = (state: at.synth.PlayerState) => {
    api.playerState = state;
    playerStateChanged.emit({ state });
  };
  return { api, lookup, setState, position: (currentTick: number) => playerPositionChanged.emit({ currentTick, isSeek: false }) };
}

const drive = (api: ReturnType<typeof fakeApi>['api'], countIn = true) => driveBeatWidget(api as unknown as at.AlphaTabApi, { countIn });

afterEach(() => {
  vi.useRealTimers();
});

describe('driveBeatWidget', () => {
  it('names the bar and beat of a repeat’s second pass from the playback-order tick cache', () => {
    const f = fakeApi({ midiLoaded: true });
    const dispose = drive(f.api);
    f.setState(at.synth.PlayerState.Playing);
    // Second pass of bar 2 starts at 7680; of the 3/4 bar 3 at 11520.
    f.position(7680 + 960);
    expect(get(beatWidgetState)).toEqual({ phase: 'playing', barNumber: 2, beatInBar: 2, beatCount: 4, beatDurationMs: 500 });
    f.position(11520 + 1920);
    expect(get(beatWidgetState)).toEqual({ phase: 'playing', barNumber: 3, beatInBar: 3, beatCount: 3, beatDurationMs: 500 });
    dispose();
  });

  it('shows a one-beat pickup as beat 4 of 4 at the quarter-note duration', () => {
    const f = fakeApi({ midiLoaded: true });
    const dispose = drive(f.api);
    f.setState(at.synth.PlayerState.Playing);
    f.position(10);
    expect(get(beatWidgetState)).toEqual({ phase: 'playing', barNumber: 1, beatInBar: 4, beatCount: 4, beatDurationMs: 500 });
    f.position(960);
    expect(get(beatWidgetState)).toMatchObject({ barNumber: 2, beatInBar: 1, beatCount: 4 });
    dispose();
  });

  it('reads the written bars before the MIDI has loaded, and the tick cache once it has', () => {
    const f = fakeApi({ midiLoaded: false });
    const dispose = drive(f.api);
    f.setState(at.synth.PlayerState.Playing);
    f.position(10);
    expect(get(beatWidgetState)).toMatchObject({ barNumber: 1, beatInBar: 4, beatCount: 4, beatDurationMs: 500 });
    // Written order has no second pass: 7680 is bar 4's start there.
    f.position(7680 + 960);
    expect(get(beatWidgetState)).toMatchObject({ barNumber: 4, beatInBar: 2 });
    f.api.tickCache = f.lookup;
    f.position(7680 + 1920);
    expect(get(beatWidgetState)).toMatchObject({ barNumber: 2, beatInBar: 3 });
    dispose();
  });

  it('counts in seven steps from a one-beat pickup in 4/4, as the engine clicks, at the real beat duration', () => {
    vi.useFakeTimers();
    const f = fakeApi({ midiLoaded: true });
    f.api.countInVolume = 1;
    const dispose = drive(f.api);
    f.setState(at.synth.PlayerState.Playing);
    // The count-in's step count rides in beatCount, so the widget counts down 7 → 1.
    expect(get(beatWidgetState)).toEqual({ phase: 'count-in', barNumber: 1, beatInBar: 1, beatCount: 7, beatDurationMs: 500 });
    vi.advanceTimersByTime(499);
    expect(get(beatWidgetState).beatInBar).toBe(1);
    vi.advanceTimersByTime(1);
    expect(get(beatWidgetState).beatInBar).toBe(2);
    vi.advanceTimersByTime(2500);
    expect(get(beatWidgetState)).toMatchObject({ phase: 'count-in', beatInBar: 7, beatCount: 7 });
    // Nothing is left to step: it stays on the last click until the song's first position.
    vi.advanceTimersByTime(5000);
    expect(get(beatWidgetState)).toMatchObject({ phase: 'count-in', beatInBar: 7, beatCount: 7 });
    f.position(10);
    expect(get(beatWidgetState)).toEqual({ phase: 'playing', barNumber: 1, beatInBar: 4, beatCount: 4, beatDurationMs: 500 });
    dispose();
  });

  it('counts in the bar’s earlier beats too from a start in the middle of a bar', () => {
    vi.useFakeTimers();
    const f = fakeApi({ midiLoaded: true });
    f.api.countInVolume = 1;
    // Beat 3 of bar 2, read back a tick late as alphaTab does.
    f.api.tickPosition = 960 + 1920 + 1;
    const dispose = drive(f.api);
    f.setState(at.synth.PlayerState.Playing);
    expect(get(beatWidgetState)).toEqual({ phase: 'count-in', barNumber: 2, beatInBar: 1, beatCount: 6, beatDurationMs: 500 });
    vi.advanceTimersByTime(2500);
    expect(get(beatWidgetState)).toMatchObject({ phase: 'count-in', beatInBar: 6, beatCount: 6 });
    dispose();
  });

  it('counts in a full 4/4 bar from a later bar’s start', () => {
    vi.useFakeTimers();
    const f = fakeApi({ midiLoaded: true });
    f.api.countInVolume = 1;
    f.api.tickPosition = 960;
    const dispose = drive(f.api);
    f.setState(at.synth.PlayerState.Playing);
    expect(get(beatWidgetState)).toEqual({ phase: 'count-in', barNumber: 2, beatInBar: 1, beatCount: 4, beatDurationMs: 500 });
    dispose();
  });

  it('stops listening and goes idle when disposed', () => {
    const f = fakeApi({ midiLoaded: true });
    const dispose = drive(f.api);
    f.setState(at.synth.PlayerState.Playing);
    f.position(960);
    dispose();
    expect(f.api.playerStateChanged.count() + f.api.playerPositionChanged.count()).toBe(0);
    expect(get(beatWidgetState).phase).toBe('idle');
    f.position(7680);
    expect(get(beatWidgetState).phase).toBe('idle');
  });
});
