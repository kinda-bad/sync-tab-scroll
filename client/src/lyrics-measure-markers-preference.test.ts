import { beforeEach, describe, expect, it } from 'vitest';
import {
  BAR_LINE_STORAGE_KEY,
  BAR_NUMBER_STORAGE_KEY,
  LEGACY_STORAGE_KEY,
  loadStoredMeasureMarkers,
  persistMeasureMarkers,
} from './lyrics-measure-markers-preference';

// Same node-env localStorage stub as metronome-preference.test.ts — vitest
// here runs without jsdom.
function fakeLocalStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
}

// feedback-settings-playback-and-view-tabs-5d21 F005: "Measure markers" is
// two settings, the bar line and the bar number.
describe('measure markers preference (client-local, per participant)', () => {
  beforeEach(() => {
    (globalThis as unknown as { localStorage: ReturnType<typeof fakeLocalStorage> }).localStorage = fakeLocalStorage();
  });

  it('defaults both parts to off when nothing is stored', () => {
    expect(loadStoredMeasureMarkers()).toEqual({ barLine: false, barNumber: false });
  });

  it('round-trips each part independently', () => {
    persistMeasureMarkers({ barLine: true, barNumber: false });
    expect(loadStoredMeasureMarkers()).toEqual({ barLine: true, barNumber: false });
    persistMeasureMarkers({ barLine: false, barNumber: true });
    expect(loadStoredMeasureMarkers()).toEqual({ barLine: false, barNumber: true });
  });

  it('migrates the old single toggle: "on" turns both parts on', () => {
    localStorage.setItem(LEGACY_STORAGE_KEY, 'on');
    expect(loadStoredMeasureMarkers()).toEqual({ barLine: true, barNumber: true });
  });

  it('migrates the old single toggle: "off" keeps both parts off', () => {
    localStorage.setItem(LEGACY_STORAGE_KEY, 'off');
    expect(loadStoredMeasureMarkers()).toEqual({ barLine: false, barNumber: false });
  });

  it('a stored new value wins over the old toggle, and persisting retires the old key', () => {
    localStorage.setItem(LEGACY_STORAGE_KEY, 'on');
    persistMeasureMarkers({ barLine: false, barNumber: true });
    expect(localStorage.getItem(LEGACY_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(BAR_LINE_STORAGE_KEY)).toBe('off');
    expect(localStorage.getItem(BAR_NUMBER_STORAGE_KEY)).toBe('on');
    expect(loadStoredMeasureMarkers()).toEqual({ barLine: false, barNumber: true });
  });

  it('treats a garbage stored value as off', () => {
    localStorage.setItem(BAR_LINE_STORAGE_KEY, 'banana');
    localStorage.setItem(BAR_NUMBER_STORAGE_KEY, 'banana');
    expect(loadStoredMeasureMarkers()).toEqual({ barLine: false, barNumber: false });
  });
});
