import { beforeEach, describe, expect, it } from 'vitest';
import { STORAGE_KEY, loadStoredLyricsVisible, persistLyricsVisible } from './lyrics-visible-preference';

function fakeLocalStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

describe('lyrics-visible preference (Settings › Lyrics, personal)', () => {
  beforeEach(() => {
    (globalThis as unknown as { localStorage: ReturnType<typeof fakeLocalStorage> }).localStorage = fakeLocalStorage();
  });

  it('defaults to shown', () => {
    expect(loadStoredLyricsVisible()).toBe(true);
  });

  it('round-trips through persistence', () => {
    persistLyricsVisible(false);
    expect(loadStoredLyricsVisible()).toBe(false);
    persistLyricsVisible(true);
    expect(loadStoredLyricsVisible()).toBe(true);
  });

  it('treats a garbage stored value as shown', () => {
    localStorage.setItem(STORAGE_KEY, 'banana');
    expect(loadStoredLyricsVisible()).toBe(true);
  });
});
