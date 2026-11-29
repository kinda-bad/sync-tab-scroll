import { beforeEach, describe, expect, it } from 'vitest';
import { get } from 'svelte/store';
import { enumCodec, nullableNumberCodec, onChange, onOffCodec, persisted, stringSetCodec } from './persisted';

// vitest here runs without jsdom: a Map-backed stand-in for localStorage.
function fakeLocalStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
}

let storage: ReturnType<typeof fakeLocalStorage>;
// Stores are one per key for the page's lifetime, so each test uses its own keys.
let n = 0;
const key = (name: string) => `test:${name}:${++n}`;

beforeEach(() => {
  storage = fakeLocalStorage();
  (globalThis as unknown as { localStorage: unknown }).localStorage = storage;
});

describe('persisted', () => {
  it('reads the default when nothing is stored', () => {
    expect(get(persisted(key('a'), onOffCodec, { default: true }))).toBe(true);
    expect(get(persisted(key('b'), onOffCodec, { default: false }))).toBe(false);
  });

  it('reads the default for an invalid stored value', () => {
    const k = key('bad');
    storage.setItem(k, 'garbage');
    expect(get(persisted(k, onOffCodec, { default: true }))).toBe(true);
  });

  it('writes through to storage and notifies subscribers', () => {
    const k = key('w');
    const store = persisted(k, onOffCodec, { default: false });
    const seen: boolean[] = [];
    const unsubscribe = store.subscribe((v) => seen.push(v));
    store.set(true);
    store.update((v) => !v);
    unsubscribe();
    expect(seen).toEqual([false, true, false]);
    expect(storage.getItem(k)).toBe('off');
  });

  it('returns the same store for the same key', () => {
    const k = key('same');
    const a = persisted(k, onOffCodec, { default: false });
    const b = persisted(k, onOffCodec, { default: false });
    expect(a).toBe(b);
  });

  it('re-reads storage when it gains its first subscriber', () => {
    const k = key('fresh');
    const store = persisted(k, onOffCodec, { default: false });
    expect(get(store)).toBe(false);
    storage.setItem(k, 'on');
    expect(get(store)).toBe(true);
  });

  it('removes the key when the codec encodes null', () => {
    const k = key('null');
    const store = persisted(k, nullableNumberCodec, { default: null });
    store.set(4);
    expect(storage.getItem(k)).toBe('4');
    store.set(null);
    expect(storage.data.has(k)).toBe(false);
    expect(get(store)).toBeNull();
  });

  describe('legacy key', () => {
    it('falls back to the legacy value when the key holds nothing', () => {
      const legacy = key('legacy');
      storage.setItem(legacy, 'on');
      expect(get(persisted(key('new'), onOffCodec, { default: false, legacyKey: legacy }))).toBe(true);
    });

    it('prefers its own key over the legacy one', () => {
      const legacy = key('legacy');
      const k = key('own');
      storage.setItem(legacy, 'on');
      storage.setItem(k, 'off');
      expect(get(persisted(k, onOffCodec, { default: false, legacyKey: legacy }))).toBe(false);
    });

    it('retires the legacy key on the first write', () => {
      const legacy = key('legacy');
      const k = key('own');
      storage.setItem(legacy, 'on');
      persisted(k, onOffCodec, { default: false, legacyKey: legacy }).set(false);
      expect(storage.data.has(legacy)).toBe(false);
      expect(storage.getItem(k)).toBe('off');
    });

    it('two stores split from one legacy key each keep the migrated value after either is written', () => {
      // Stores are created at import time, before storage holds anything.
      const legacy = key('legacy');
      const visual = persisted(key('visual'), onOffCodec, { default: false, legacyKey: legacy });
      const audible = persisted(key('audible'), onOffCodec, { default: false, legacyKey: legacy });
      storage.setItem(legacy, 'on');
      visual.set(false);
      expect(storage.data.has(legacy)).toBe(false);
      expect(get(visual)).toBe(false);
      expect(get(audible)).toBe(true);
    });
  });

  describe('guarded storage', () => {
    it('falls back to the default when localStorage is missing', () => {
      delete (globalThis as { localStorage?: unknown }).localStorage;
      expect(get(persisted(key('none'), onOffCodec, { default: true }))).toBe(true);
    });

    it('keeps a written value for this visit when storage throws', () => {
      (globalThis as unknown as { localStorage: unknown }).localStorage = {
        getItem: () => {
          throw new Error('blocked');
        },
        setItem: () => {
          throw new Error('full');
        },
        removeItem: () => {},
      };
      const store = persisted(key('throws'), onOffCodec, { default: false });
      expect(get(store)).toBe(false);
      store.set(true);
      expect(get(store)).toBe(true);
    });
  });
});

describe('codecs', () => {
  it('onOffCodec stores on/off and rejects anything else', () => {
    expect(onOffCodec.encode(true)).toBe('on');
    expect(onOffCodec.encode(false)).toBe('off');
    expect(onOffCodec.decode('on')).toBe(true);
    expect(onOffCodec.decode('off')).toBe(false);
    expect(onOffCodec.decode('yes')).toBeUndefined();
  });

  it('enumCodec accepts only its values', () => {
    const codec = enumCodec(['small', 'large'] as const);
    expect(codec.decode('small')).toBe('small');
    expect(codec.decode('huge')).toBeUndefined();
    expect(codec.encode('large')).toBe('large');
  });

  it('nullableNumberCodec round-trips numbers and rejects non-numbers', () => {
    expect(nullableNumberCodec.decode('5')).toBe(5);
    expect(nullableNumberCodec.decode('abc')).toBeUndefined();
    expect(nullableNumberCodec.encode(null)).toBeNull();
    expect(nullableNumberCodec.encode(3)).toBe('3');
  });

  it('stringSetCodec round-trips a JSON array of strings and rejects malformed JSON', () => {
    expect([...(stringSetCodec.decode('["a","b",3]') ?? [])]).toEqual(['a', 'b']);
    expect(stringSetCodec.decode('{"a":1}')).toBeUndefined();
    expect(stringSetCodec.decode('not json')).toBeUndefined();
    expect(stringSetCodec.encode(new Set(['x']))).toBe('["x"]');
  });
});

describe('onChange', () => {
  it('skips the current value and reports later ones until unsubscribed', () => {
    const store = persisted(key('change'), onOffCodec, { default: false });
    const seen: boolean[] = [];
    const stop = onChange(store, (v) => seen.push(v));
    store.set(true);
    stop();
    store.set(false);
    expect(seen).toEqual([true]);
  });
});
