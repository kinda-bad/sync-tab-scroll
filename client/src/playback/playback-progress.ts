import { writable } from 'svelte/store';

/**
 * Real playback position (0–1), local to this participant's own alphaTab
 * instance, read by App.svelte's hazard-strip fill in the Playback view.
 * A narrow store of its own (constitution Principle I): it changes on
 * every `playerPositionChanged`, and in clientStore it woke every
 * clientStore subscriber that often. Its one writer is the playback
 * engine; `resetPlaybackProgress` is the one reset.
 */
export const playbackProgress = writable(0);

/**
 * Back to 0, so a stale value from the last playback doesn't briefly show
 * before the next one's first position event (the bar's Stop, a song
 * switch from Playback, leaving the session).
 */
export function resetPlaybackProgress(): void {
  playbackProgress.set(0);
}
