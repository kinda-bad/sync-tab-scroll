import { writable, type Readable } from 'svelte/store';

/** Which Settings › Playback Measure input a pick fills. */
export type MeasurePickTarget = 'start-marker' | 'early-stop' | 'lobby-cursor';

/** The active pick from the tab, or null when none is. */
export type MeasurePick = { target: MeasurePickTarget } | null;

/**
 * Picking a measure from the tab (pick-measure-from-tab, ui.md "Pick from
 * the tab"): a narrow single-writer store (constitution Principle I) for
 * the one pick that can be active on this device. Only the functions below
 * write it; the Menu, the pick banner, the engine binding and the global
 * key guards all read this store, so "a pick is active" is
 * `get(measurePick) !== null` everywhere.
 */
const store = writable<MeasurePick>(null);
export const measurePick: Readable<MeasurePick> = { subscribe: store.subscribe };

let settle: ((bar: number | null) => void) | null = null;

function end(bar: number | null): void {
  if (!settle) return;
  const done = settle;
  settle = null;
  store.set(null);
  done(bar);
}

/** Starts a pick for `target`, cancelling any pick already active. Resolves with the picked 1-based bar, or null when cancelled. */
export function startMeasurePick(target: MeasurePickTarget): Promise<number | null> {
  end(null);
  return new Promise((resolve) => {
    settle = resolve;
    store.set({ target });
  });
}

/** Ends the active pick with a bar; a no-op with no pick active. */
export function resolveMeasurePick(bar: number): void {
  end(bar);
}

/** Ends the active pick without a bar; a no-op with no pick active. */
export function cancelMeasurePick(): void {
  end(null);
}
