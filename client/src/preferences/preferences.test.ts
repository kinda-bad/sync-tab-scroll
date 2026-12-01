import { beforeEach, describe, expect, it } from 'vitest';
import { get, type Writable } from 'svelte/store';
import {
  audibleMetronome,
  barsPerRow,
  collapsedCatalogues,
  effectiveBarsPerRow,
  horizontalView,
  lyricsTickerAnchor,
  lyricsTickerFontSize,
  lyricsTickerPosition,
  lyricsTickerScroll,
  lyricsVisible,
  measureBarLine,
  measureBarNumber,
  measureMarkers,
  mutedByDefault,
  trackMute,
  trackMutes,
  visualMetronome,
} from './preferences';

// vitest here runs without jsdom: a Map-backed stand-in for localStorage,
// fresh for every test (the stores re-read it on their first subscriber).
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
beforeEach(() => {
  storage = fakeLocalStorage();
  (globalThis as unknown as { localStorage: unknown }).localStorage = storage;
});

/**
 * Each preference's storage key, default, a value it stores (and how) and
 * an invalid stored value that must read as the default. The keys and
 * formats are the ones each setting has always used: changing one here
 * would lose every user's stored setting.
 */
const CASES: { name: string; store: Writable<unknown>; key: string; fallback: unknown; value: unknown; raw: string; invalid: string }[] = [
  { name: 'lyrics visible', store: lyricsVisible, key: 'sync-tab-scroll:lyrics-visible', fallback: true, value: false, raw: 'off', invalid: 'banana' },
  { name: 'ticker font size', store: lyricsTickerFontSize, key: 'sync-tab-scroll:lyrics-ticker-font-size', fallback: 'large', value: 'huge', raw: 'huge', invalid: 'gigantic' },
  { name: 'ticker position', store: lyricsTickerPosition, key: 'sync-tab-scroll:lyrics-ticker-position', fallback: 'top', value: 'bottom', raw: 'bottom', invalid: 'middle' },
  { name: 'ticker anchor', store: lyricsTickerAnchor, key: 'sync-tab-scroll:lyrics-ticker-anchor', fallback: 'center', value: 'left', raw: 'left', invalid: 'right' },
  { name: 'ticker scroll', store: lyricsTickerScroll, key: 'sync-tab-scroll:lyrics-ticker-scroll', fallback: 'glide', value: 'line', raw: 'line', invalid: 'jump' },
  { name: 'measure bar line', store: measureBarLine, key: 'sync-tab-scroll:lyrics-measure-bar-line', fallback: true, value: false, raw: 'off', invalid: 'banana' },
  { name: 'measure bar number', store: measureBarNumber, key: 'sync-tab-scroll:lyrics-measure-bar-number', fallback: true, value: false, raw: 'off', invalid: 'banana' },
  { name: 'visual metronome', store: visualMetronome, key: 'sync-tab-scroll:metronome-visual', fallback: false, value: true, raw: 'on', invalid: 'banana' },
  { name: 'audible metronome', store: audibleMetronome, key: 'sync-tab-scroll:metronome-audible', fallback: false, value: true, raw: 'on', invalid: 'banana' },
  { name: 'track mute', store: trackMute('song-1', 2, []), key: 'sync-tab-scroll:mute:song-1:2', fallback: false, value: true, raw: 'on', invalid: 'banana' },
  { name: 'bars per row', store: barsPerRow, key: 'sync-tab-scroll:bars-per-row', fallback: null, value: 4, raw: '4', invalid: 'abc' },
  { name: 'horizontal view', store: horizontalView, key: 'sync-tab-scroll:horizontal-view', fallback: false, value: true, raw: 'on', invalid: 'banana' },
  {
    name: 'collapsed catalogues',
    store: collapsedCatalogues as Writable<unknown>,
    key: 'sync-tab-scroll:collapsed-catalogues',
    fallback: new Set(),
    value: new Set(['default', 'pack-b']),
    raw: '["default","pack-b"]',
    invalid: '{"a":1}',
  },
];

describe.each(CASES)('$name preference', ({ store, key, fallback, value, raw, invalid }) => {
  it('reads its default when nothing is stored', () => {
    expect(get(store)).toEqual(fallback);
  });

  it('stores under its key in its format and reads it back', () => {
    store.set(value);
    expect(storage.getItem(key)).toBe(raw);
    expect(get(store)).toEqual(value);
  });

  it('reads a value stored by an earlier visit', () => {
    storage.setItem(key, raw);
    expect(get(store)).toEqual(value);
  });

  it('reads an invalid stored value as the default', () => {
    storage.setItem(key, invalid);
    expect(get(store)).toEqual(fallback);
  });
});

describe('bars per row', () => {
  it('stores Auto as no key at all', () => {
    barsPerRow.set(4);
    barsPerRow.set(null);
    expect(storage.data.has('sync-tab-scroll:bars-per-row')).toBe(false);
    expect(get(barsPerRow)).toBeNull();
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

describe('collapsed catalogues', () => {
  it('drops non-string entries', () => {
    storage.setItem('sync-tab-scroll:collapsed-catalogues', '["default", 3, null]');
    expect(get(collapsedCatalogues)).toEqual(new Set(['default']));
  });
});

describe('track mute', () => {
  it('keeps mutes separate per song and per track', () => {
    trackMute('song-1', 0, []).set(true);
    expect(get(trackMute('song-2', 0, []))).toBe(false);
    expect(get(trackMute('song-1', 1, []))).toBe(false);
  });

  it('a part the band does not play starts muted until set', () => {
    const parts = [{ trackIndex: 0 }, { trackIndex: 1, unused: true }];
    expect(mutedByDefault(parts, 0)).toBe(false);
    expect(mutedByDefault(parts, 1)).toBe(true);
    expect(mutedByDefault(parts, 5)).toBe(false);
    expect(get(trackMutes('song-4', parts))).toEqual({ 0: false, 1: true });
    trackMute('song-4', 1, parts).set(false);
    expect(get(trackMutes('song-4', parts))).toEqual({ 0: false, 1: false });
  });

  it("an unused part's default doesn't depend on which caller asked first", () => {
    const parts = [{ trackIndex: 0 }, { trackIndex: 1, unused: true }];
    // A caller without the parts creates the stored mute first...
    expect(get(trackMute('song-5', 1, []))).toBe(false);
    // ...and one with them still gets the part's own default.
    expect(get(trackMute('song-5', 1, parts))).toBe(true);
    expect(get(trackMutes('song-5', parts))).toEqual({ 0: false, 1: true });
  });

  it('a truthy non-boolean unused still counts', () => {
    expect(mutedByDefault([{ trackIndex: 0, unused: 'true' as unknown as boolean }], 0)).toBe(true);
  });

  it("trackMutes gathers a song's parts by track index", () => {
    trackMute('song-3', 1, []).set(true);
    expect(get(trackMutes('song-3', [{ trackIndex: 0 }, { trackIndex: 1 }]))).toEqual({ 0: false, 1: true });
  });
});

// Both split settings fall back to the old single toggle until written.
describe.each([
  {
    name: 'metronome',
    legacy: 'sync-tab-scroll:metronome',
    a: visualMetronome,
    aKey: 'sync-tab-scroll:metronome-visual',
    b: audibleMetronome,
    bKey: 'sync-tab-scroll:metronome-audible',
  },
  {
    name: 'measure markers',
    legacy: 'sync-tab-scroll:lyrics-measure-markers',
    a: measureBarLine,
    aKey: 'sync-tab-scroll:lyrics-measure-bar-line',
    b: measureBarNumber,
    bKey: 'sync-tab-scroll:lyrics-measure-bar-number',
  },
])('$name migration from the old single toggle', ({ legacy, a, aKey, b, bKey }) => {
  it('"on" turns both on', () => {
    storage.setItem(legacy, 'on');
    expect(get(a)).toBe(true);
    expect(get(b)).toBe(true);
  });

  it('"off" keeps both off', () => {
    storage.setItem(legacy, 'off');
    expect(get(a)).toBe(false);
    expect(get(b)).toBe(false);
  });

  it('changing one keeps the other at its migrated value and retires the old key', () => {
    storage.setItem(legacy, 'on');
    a.set(false);
    expect(get(a)).toBe(false);
    expect(get(b)).toBe(true);
    expect(storage.getItem(legacy)).toBeNull();
    expect(storage.getItem(aKey)).toBe('off');
    expect(storage.getItem(bKey)).toBe('on');
  });

  it('a stored new value wins over the old toggle', () => {
    storage.setItem(legacy, 'on');
    storage.setItem(aKey, 'off');
    expect(get(a)).toBe(false);
    expect(get(b)).toBe(true);
  });
});

describe('measureMarkers', () => {
  it('combines the two settings', () => {
    measureBarLine.set(false);
    expect(get(measureMarkers)).toEqual({ barLine: false, barNumber: true });
  });
});
