import { describe, expect, it, beforeEach } from 'vitest';
import { get } from 'svelte/store';
import { cancelMeasurePick, measurePick, resolveMeasurePick, startMeasurePick } from './measure-pick';

beforeEach(() => cancelMeasurePick());

describe('measure pick', () => {
  it('starting sets the store, and resolving ends it with the bar', async () => {
    const result = startMeasurePick('early-stop');
    expect(get(measurePick)).toEqual({ target: 'early-stop' });
    resolveMeasurePick(7);
    expect(get(measurePick)).toBeNull();
    await expect(result).resolves.toBe(7);
  });

  it('cancelling resolves null and clears the store', async () => {
    const result = startMeasurePick('lobby-cursor');
    cancelMeasurePick();
    expect(get(measurePick)).toBeNull();
    await expect(result).resolves.toBeNull();
  });

  it('starting a second pick cancels the first', async () => {
    const first = startMeasurePick('start-marker');
    const second = startMeasurePick('lobby-cursor');
    expect(get(measurePick)).toEqual({ target: 'lobby-cursor' });
    await expect(first).resolves.toBeNull();
    resolveMeasurePick(3);
    await expect(second).resolves.toBe(3);
  });

  it('resolving or cancelling with no pick active does nothing', () => {
    const seen: unknown[] = [];
    const unsubscribe = measurePick.subscribe((v) => seen.push(v));
    resolveMeasurePick(4);
    cancelMeasurePick();
    unsubscribe();
    expect(seen).toEqual([null]);
  });
});
