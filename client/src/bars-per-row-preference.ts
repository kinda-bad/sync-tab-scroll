/**
 * Personal, this-device-only bars-per-row preference (ui.md Settings › View)
 * — mirrors metronome-preference.ts's localStorage pattern. `null` means
 * "Auto" (alphaTab's default auto-wrap). While the host's "Everyone follows
 * me" toggle is on (`Session.hostBarsPerRow`, feedback-settings-playback-and-
 * view-tabs-5d21 F004), the host's own choice shadows it; the stored value is
 * never changed by that, so it comes back when the toggle goes off. Its
 * stored meaning is unchanged by F004, so it needs no migration.
 */
import { writable } from 'svelte/store';
import type { HostBarsPerRow } from '@sync-tab-scroll/shared';

export const STORAGE_KEY = 'sync-tab-scroll:bars-per-row';

export function loadStoredBarsPerRow(): number | null {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw === null) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/**
 * Reactive mirror of the persisted preference, so the live tab re-lays-out
 * the moment it changes (App.svelte) — a plain localStorage read can't
 * notify. Kept in sync by `persistBarsPerRow`, the single write path.
 */
export const barsPerRowStore = writable<number | null>(typeof localStorage !== 'undefined' ? loadStoredBarsPerRow() : null);

export function persistBarsPerRow(barsPerRow: number | null): void {
  if (barsPerRow === null) localStorage.removeItem(STORAGE_KEY);
  else localStorage.setItem(STORAGE_KEY, String(barsPerRow));
  barsPerRowStore.set(barsPerRow);
}

/**
 * The bars per row this participant's tab actually uses: the host's own
 * choice while everyone follows the host, otherwise the participant's own.
 * `null` is Auto either way.
 */
export function effectiveBarsPerRow(hostBarsPerRow: HostBarsPerRow | null, own: number | null): number | null {
  return hostBarsPerRow ? hostBarsPerRow.barsPerRow : own;
}
