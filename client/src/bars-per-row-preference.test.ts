import { beforeEach, describe, expect, it } from 'vitest';
import { get } from 'svelte/store';
import { STORAGE_KEY, barsPerRowStore, effectiveBarsPerRow, loadStoredBarsPerRow, persistBarsPerRow } from './bars-per-row-preference';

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

describe('bars-per-row preference (client-local, per participant)', () => {
  beforeEach(() => {
    (globalThis as unknown as { localStorage: ReturnType<typeof fakeLocalStorage> }).localStorage = fakeLocalStorage();
  });

  it('defaults to Auto (null), keeps its stored meaning, and mirrors writes into the store', () => {
    expect(loadStoredBarsPerRow()).toBeNull();
    persistBarsPerRow(4);
    expect(localStorage.getItem(STORAGE_KEY)).toBe('4');
    expect(loadStoredBarsPerRow()).toBe(4);
    expect(get(barsPerRowStore)).toBe(4);
    persistBarsPerRow(null);
    expect(loadStoredBarsPerRow()).toBeNull();
    expect(get(barsPerRowStore)).toBeNull();
  });
});

// feedback-settings-playback-and-view-tabs-5d21 F004: while the host's
// "Everyone follows me" toggle is on, everyone's layout is the host's own
// choice; off, each participant's own.
describe('effectiveBarsPerRow', () => {
  it("is the participant's own choice while the toggle is off", () => {
    expect(effectiveBarsPerRow(null, 5)).toBe(5);
    expect(effectiveBarsPerRow(null, null)).toBeNull();
  });

  it("is the host's choice while the toggle is on, Auto included", () => {
    expect(effectiveBarsPerRow({ barsPerRow: 3 }, 5)).toBe(3);
    expect(effectiveBarsPerRow({ barsPerRow: null }, 5)).toBeNull();
  });
});
