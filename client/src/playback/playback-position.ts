import { writable } from 'svelte/store';

/**
 * The current playback tick, local to this participant's own alphaTab
 * instance, read by the position strip (PlaybackStrip.svelte, ui.md
 * Position strip). Ticks, as on the wire: the strip derives its fill and
 * times through the loaded song's clock (bar-tick.ts `BarTickMap.clock`),
 * so no ratio or time is stored twice. A narrow store of its own
 * (constitution Principle I): it changes on every `playerPositionChanged`,
 * and in clientStore it woke every clientStore subscriber that often. Its
 * one writer is the playback engine; `resetPlaybackPosition` is the one
 * reset.
 */
export const playbackPosition = writable(0);

/**
 * Back to 0, so a stale value from the last playback doesn't briefly show
 * before the next one's first position event (the bar's Stop, a song
 * switch from Playback, leaving the session).
 */
export function resetPlaybackPosition(): void {
  playbackPosition.set(0);
}
