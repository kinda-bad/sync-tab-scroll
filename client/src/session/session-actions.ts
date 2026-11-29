import { get } from 'svelte/store';
import type { ClientMessage, PlaybackAction } from '@sync-tab-scroll/shared';
import { clientStore } from './store';
import { resetPlaybackProgress } from '../playback/playback-progress';

/**
 * The session's transport, readiness and start-negotiation sends, out of
 * App.svelte (constitution Principle III): the Bar and the start-
 * negotiation modals call these instead of writing to the socket and the
 * store inline. Each one is a no-op without a connection.
 */

function send(message: ClientMessage): void {
  get(clientStore).wsClient?.send(message);
}

function playbackControl(action: PlaybackAction): void {
  send({ type: 'playback-control', action });
}

export function startPlayback(): void {
  playbackControl('start');
}

export function pausePlayback(): void {
  playbackControl('pause');
}

export function resumePlayback(): void {
  playbackControl('resume');
}

/**
 * Stop, and reset the hazard strip's progress, so a stale value from this
 * playback doesn't briefly show before the next one's first position event.
 */
export function stopPlayback(): void {
  resetPlaybackProgress();
  playbackControl('stop');
}

/**
 * An ordinary ready-set: the Bar's own ready control, and the "Host wants
 * to start" modal's I'm ready (which stays open until the host's answer
 * arrives as host-start-resolved, auto-dismissed in ws-client.ts).
 */
export function sendReady(ready: boolean): void {
  send({ type: 'ready-set', ready });
}

/** The host's "Start anyway?" answer; closes that modal. */
export function answerStartConfirmation(proceed: boolean): void {
  send({ type: 'start-confirmation-answer', proceed });
  dismissStartConfirmation();
}

/** Esc or × on "Start anyway?": sends nothing, the negotiation stays pending server-side. */
export function dismissStartConfirmation(): void {
  clientStore.update((s) => ({ ...s, startConfirmationOpen: false }));
}

/** Esc or × on "Host wants to start": sends nothing. */
export function dismissHostStartPending(): void {
  clientStore.update((s) => ({ ...s, hostStartPendingOpen: false }));
}
