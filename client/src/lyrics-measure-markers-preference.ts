/**
 * "Measure markers" (ui.md Settings › Lyrics) is a personal, this-device-only
 * preference controlling what the lyrics ticker and the horizontal view's
 * band draw at each measure boundary: the bar line and the bar number, two
 * separate settings (feedback-settings-playback-and-view-tabs-5d21 F005).
 * Same localStorage pattern as metronome-preference.ts; both default off.
 *
 * Migration: before the split, one toggle (`LEGACY_STORAGE_KEY`) showed
 * both. A part with no stored value of its own falls back to it, so an old
 * "on" shows both parts and an old "off" (or nothing) shows neither.
 * Persisting writes both new keys and retires the old one.
 */
export const BAR_LINE_STORAGE_KEY = 'sync-tab-scroll:lyrics-measure-bar-line';
export const BAR_NUMBER_STORAGE_KEY = 'sync-tab-scroll:lyrics-measure-bar-number';
export const LEGACY_STORAGE_KEY = 'sync-tab-scroll:lyrics-measure-markers';

/** Which parts of a measure marker are drawn. */
export interface MeasureMarkers {
  barLine: boolean;
  barNumber: boolean;
}

/** True when a marker draws anything at all. */
export function anyMeasureMarker(markers: MeasureMarkers): boolean {
  return markers.barLine || markers.barNumber;
}

function loadPart(key: string): boolean {
  const stored = localStorage.getItem(key) ?? localStorage.getItem(LEGACY_STORAGE_KEY);
  return stored === 'on';
}

export function loadStoredMeasureMarkers(): MeasureMarkers {
  return { barLine: loadPart(BAR_LINE_STORAGE_KEY), barNumber: loadPart(BAR_NUMBER_STORAGE_KEY) };
}

export function persistMeasureMarkers(markers: MeasureMarkers): void {
  localStorage.setItem(BAR_LINE_STORAGE_KEY, markers.barLine ? 'on' : 'off');
  localStorage.setItem(BAR_NUMBER_STORAGE_KEY, markers.barNumber ? 'on' : 'off');
  localStorage.removeItem(LEGACY_STORAGE_KEY);
}
