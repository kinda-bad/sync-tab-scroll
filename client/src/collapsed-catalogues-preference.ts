/**
 * Which catalogue sections of the Song & part modal's song list this
 * browser has collapsed (ui.md; feedback song-catalog-picker-unwieldy-7c3e
 * F002). A personal, this-device-only preference, same localStorage pattern
 * as horizontal-view-preference.ts; the server doesn't know about it.
 * Stored as a JSON array of catalogue ids. Default: nothing collapsed.
 */
export const STORAGE_KEY = 'sync-tab-scroll:collapsed-catalogues';

export function loadCollapsedCatalogues(): Set<string> {
  if (typeof localStorage === 'undefined') return new Set();
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((id): id is string => typeof id === 'string'));
  } catch {
    return new Set();
  }
}

export function persistCollapsedCatalogues(ids: Set<string>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...ids]));
  } catch {
    // Storage full or blocked: the toggle still works for this visit.
  }
}
