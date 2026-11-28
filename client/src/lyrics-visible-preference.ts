/**
 * Whether the in-tab lyrics ticker is shown: a personal, this-device-only
 * preference (Settings › Lyrics, menu-consolidation). It used to be the
 * Bar's lyrics toggle, which lived only in the engine and reset to shown
 * on every new engine; as a setting it persists like the other lyrics
 * preferences. Default shown, same as before.
 */
export const STORAGE_KEY = 'sync-tab-scroll:lyrics-visible';

export function loadStoredLyricsVisible(): boolean {
  return localStorage.getItem(STORAGE_KEY) !== 'off';
}

export function persistLyricsVisible(visible: boolean): void {
  localStorage.setItem(STORAGE_KEY, visible ? 'on' : 'off');
}
