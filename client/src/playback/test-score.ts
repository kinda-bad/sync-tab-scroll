import * as at from '@coderline/alphatab';

/**
 * Test-only: a real score from alphaTex with the playback-order tick lookup
 * alphaTab's MIDI generator builds for it (what `api.tickCache` holds once
 * the MIDI has loaded), so unit tests read real pickups and repeats.
 */
export function scoreFromTex(tex: string): { score: at.model.Score; lookup: at.midi.MidiTickLookup } {
  const settings = new at.Settings();
  const importer = new at.importer.AlphaTexImporter();
  importer.initFromString(tex, settings);
  const score = importer.readScore();
  const generator = new at.midi.MidiFileGenerator(score, settings, new at.midi.AlphaSynthMidiFileHandler(new at.midi.MidiFile()));
  generator.generate();
  return { score, lookup: generator.tickLookup };
}

/**
 * A one-beat pickup in 4/4 (bar 1), then bars 2 (4/4) and 3 (3/4) played
 * twice, then bar 4 (4/4), at 120 bpm. Playback order with start ticks:
 * 1 @0, 2 @960, 3 @4800, 2 @7680, 3 @11520, 4 @14400 (ends 18240).
 */
export const PICKUP_AND_REPEAT_TEX =
  '\\tempo 120 . \\ac 0.4.4 | \\ro 0.4.4 2.4.4 3.4.4 5.4.4 | \\rc 2 \\ts 3 4 0.4.4 2.4.4 3.4.4 | \\ts 4 4 0.4.4 2.4.4 3.4.4 5.4.4';
