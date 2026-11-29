import { beforeEach, describe, expect, it } from 'vitest';
import { get } from 'svelte/store';
import { THEMES, themePreference } from './theme';

// vitest here runs without jsdom: a Map-backed stand-in for localStorage.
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

const STORAGE_KEY = 'sync-tab-scroll:theme';

describe('themePreference (6-value data-theme set, brand.md Themes)', () => {
  beforeEach(() => {
    (globalThis as unknown as { localStorage: ReturnType<typeof fakeLocalStorage> }).localStorage = fakeLocalStorage();
  });

  it.each(THEMES)('reads %s when stored', (value) => {
    localStorage.setItem(STORAGE_KEY, value);
    expect(get(themePreference)).toBe(value);
  });

  it('defaults to dark when nothing is stored', () => {
    expect(get(themePreference)).toBe('dark');
  });

  it.each(['riot-dark', 'mono', 'mono-sepia'])('reads dark for %s, outside the 6-value set', (value) => {
    localStorage.setItem(STORAGE_KEY, value);
    expect(get(themePreference)).toBe('dark');
  });

  it('stores the chosen theme under its key', () => {
    themePreference.set('mono-light');
    expect(localStorage.getItem(STORAGE_KEY)).toBe('mono-light');
  });
});
