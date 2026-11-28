import { beforeEach, describe, expect, it } from 'vitest';
import { STORAGE_KEY, loadCollapsedCatalogues, persistCollapsedCatalogues } from './collapsed-catalogues-preference';

// Same node-env localStorage stub as metronome-preference.test.ts.
function fakeLocalStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

describe('collapsed catalogue sections (client-local, per browser)', () => {
  beforeEach(() => {
    (globalThis as unknown as { localStorage: ReturnType<typeof fakeLocalStorage> }).localStorage = fakeLocalStorage();
  });

  it('defaults to nothing collapsed (every section expanded)', () => {
    expect(loadCollapsedCatalogues()).toEqual(new Set());
  });

  it('round-trips through persistence', () => {
    persistCollapsedCatalogues(new Set(['default', 'pack-b']));
    expect(loadCollapsedCatalogues()).toEqual(new Set(['default', 'pack-b']));
    persistCollapsedCatalogues(new Set());
    expect(loadCollapsedCatalogues()).toEqual(new Set());
  });

  it('treats garbage stored values as nothing collapsed', () => {
    localStorage.setItem(STORAGE_KEY, 'banana');
    expect(loadCollapsedCatalogues()).toEqual(new Set());
    localStorage.setItem(STORAGE_KEY, '{"a":1}');
    expect(loadCollapsedCatalogues()).toEqual(new Set());
  });

  it('drops non-string entries', () => {
    localStorage.setItem(STORAGE_KEY, '["default", 3, null]');
    expect(loadCollapsedCatalogues()).toEqual(new Set(['default']));
  });
});
