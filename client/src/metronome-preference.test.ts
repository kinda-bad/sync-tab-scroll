import { beforeEach, describe, expect, it } from 'vitest';
import {
  AUDIBLE_STORAGE_KEY,
  LEGACY_STORAGE_KEY,
  VISUAL_STORAGE_KEY,
  loadStoredAudibleMetronome,
  loadStoredVisualMetronome,
  persistAudibleMetronome,
  persistVisualMetronome,
  visualMetronomeStore,
} from './metronome-preference';
import { get } from 'svelte/store';

// Same node-env localStorage stub as session-persistence.test.ts — vitest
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

// feedback-settings-playback-and-view-tabs-5d21 F007: the visual metronome
// (the beat widget) and the audible one (alphaTab's click) are separate
// settings.
describe('metronome preferences (client-local, per participant)', () => {
  beforeEach(() => {
    (globalThis as unknown as { localStorage: ReturnType<typeof fakeLocalStorage> }).localStorage = fakeLocalStorage();
  });

  it('defaults both to off when nothing is stored', () => {
    expect(loadStoredVisualMetronome()).toBe(false);
    expect(loadStoredAudibleMetronome()).toBe(false);
  });

  it('round-trips each independently', () => {
    persistVisualMetronome(true);
    expect(loadStoredVisualMetronome()).toBe(true);
    expect(loadStoredAudibleMetronome()).toBe(false);
    persistAudibleMetronome(true);
    persistVisualMetronome(false);
    expect(loadStoredVisualMetronome()).toBe(false);
    expect(loadStoredAudibleMetronome()).toBe(true);
  });

  it('migrates the old single toggle: "on" turns both on', () => {
    localStorage.setItem(LEGACY_STORAGE_KEY, 'on');
    expect(loadStoredVisualMetronome()).toBe(true);
    expect(loadStoredAudibleMetronome()).toBe(true);
  });

  it('migrates the old single toggle: "off" keeps both off', () => {
    localStorage.setItem(LEGACY_STORAGE_KEY, 'off');
    expect(loadStoredVisualMetronome()).toBe(false);
    expect(loadStoredAudibleMetronome()).toBe(false);
  });

  it('changing one after migration keeps the other at its migrated value, and retires the old key', () => {
    localStorage.setItem(LEGACY_STORAGE_KEY, 'on');
    persistVisualMetronome(false);
    expect(loadStoredVisualMetronome()).toBe(false);
    expect(loadStoredAudibleMetronome()).toBe(true);
    expect(localStorage.getItem(LEGACY_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(VISUAL_STORAGE_KEY)).toBe('off');
    expect(localStorage.getItem(AUDIBLE_STORAGE_KEY)).toBe('on');
  });

  it('keeps the visual store in step with the visual setting only', () => {
    persistVisualMetronome(true);
    expect(get(visualMetronomeStore)).toBe(true);
    persistAudibleMetronome(false);
    expect(get(visualMetronomeStore)).toBe(true);
    persistVisualMetronome(false);
    expect(get(visualMetronomeStore)).toBe(false);
  });

  it('treats a garbage stored value as off', () => {
    localStorage.setItem(VISUAL_STORAGE_KEY, 'banana');
    localStorage.setItem(AUDIBLE_STORAGE_KEY, 'banana');
    expect(loadStoredVisualMetronome()).toBe(false);
    expect(loadStoredAudibleMetronome()).toBe(false);
  });
});
