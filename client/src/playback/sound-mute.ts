import type { AlphaTabApi } from '@coderline/alphatab';

/**
 * Applies the Bar's "Mute sound" (preferences.ts `soundMuted`) to one
 * alphaTab instance. `masterVolume` covers the synth, its metronome and
 * count-in, and, in recording mode, the backing track's <audio> volume.
 * iOS Safari ignores an audio element's `volume`, so the element is also
 * `muted` directly; alphaTab exposes it only on its audio-element output.
 * Playback, and the clock it drives, keep running either way.
 */
export function applySoundMuted(api: AlphaTabApi, muted: boolean): void {
  api.masterVolume = muted ? 0 : 1;
  const audio = (api.player?.output as unknown as { audioElement?: HTMLMediaElement } | undefined)?.audioElement;
  if (audio) audio.muted = muted;
}
