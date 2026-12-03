import type { AlphaTabApi } from '@coderline/alphatab';
import * as atLib from '@coderline/alphatab';
import { barTickMap, barTickMapFromLookup } from './bar-tick';
import { recordingClock, synthClock } from './song-clock';

/**
 * Publishes the loaded song's bar map, with its beats and clock
 * (progress-strip-times-and-seek, ui.md Position strip), for one engine:
 *
 * - at `midiLoad`, the playback-order map from the tick cache with the
 *   synth's clock;
 * - in recording mode (engine truth: the score carries a backing track, the
 *   same test session-sync-binding.ts uses), the recording's clock instead,
 *   once its length is known: the audio element's metadata may load after
 *   the MIDI, so its `durationchange` is followed too.
 *
 * Returns the disposer the engine runs on teardown (constitution Principle X).
 */
export function bindSongClock(api: AlphaTabApi): () => void {
  let audio: HTMLMediaElement | null = null;

  const publish = () => {
    const lookup = api.tickCache;
    if (!lookup) return;
    const map = barTickMapFromLookup(lookup);
    const score = api.score;
    if (score?.backingTrack != null) {
      const lengthMs = recordingLengthMs();
      const syncPoints = lengthMs > 0 ? atLib.midi.MidiFileGenerator.generateSyncPoints(score) : [];
      if (syncPoints.length > 0) map.clock = recordingClock(synthClock(lookup), syncPoints, lengthMs);
    }
    barTickMap.set(map);
  };

  // alphaTab reads the length off its <audio> element, the same element
  // sound-mute.ts reaches; 0 until the metadata has loaded.
  const recordingLengthMs = () => {
    const output = api.player?.output as unknown as { backingTrackDuration?: number; audioElement?: HTMLMediaElement } | undefined;
    if (output?.audioElement && output.audioElement !== audio) {
      audio?.removeEventListener('durationchange', publish);
      audio = output.audioElement;
      audio.addEventListener('durationchange', publish);
    }
    const ms = output?.backingTrackDuration ?? 0;
    return Number.isFinite(ms) && ms > 0 ? ms : 0;
  };

  api.midiLoad.on(publish);
  api.playerReady.on(publish);
  return () => {
    api.midiLoad.off(publish);
    api.playerReady.off(publish);
    audio?.removeEventListener('durationchange', publish);
  };
}
