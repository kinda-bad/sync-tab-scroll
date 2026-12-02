import * as at from '@coderline/alphatab';

/**
 * Test-only: a real score from alphaTex with the playback-order tick lookup
 * alphaTab's MIDI generator builds for it (what `api.tickCache` holds once
 * the MIDI has loaded), so unit tests read real pickups and repeats, and
 * the generated MIDI file itself.
 */
export function scoreFromTex(tex: string): { score: at.model.Score; lookup: at.midi.MidiTickLookup; midi: at.midi.MidiFile } {
  const settings = new at.Settings();
  const importer = new at.importer.AlphaTexImporter();
  importer.initFromString(tex, settings);
  const score = importer.readScore();
  const midi = new at.midi.MidiFile();
  const generator = new at.midi.MidiFileGenerator(score, settings, new at.midi.AlphaSynthMidiFileHandler(midi));
  generator.generate();
  return { score, lookup: generator.tickLookup, midi };
}

/** A metronome click alphaTab generated for a score: its tick and its 1-based beat in the bar. */
export interface MetronomeClick {
  tick: number;
  beat: number;
}

/** Test-only: the metronome clicks in the MIDI alphaTab generated, in playback order (the clicks the audible metronome plays). */
export function metronomeClicks(midi: at.midi.MidiFile): MetronomeClick[] {
  return midi.events
    .filter((e): e is at.midi.AlphaTabMetronomeEvent => e instanceof at.midi.AlphaTabMetronomeEvent)
    .map((e) => ({ tick: e.tick, beat: e.metronomeNumerator + 1 }))
    .sort((a, b) => a.tick - b.tick);
}

/** What alphaTab's own player did for a count-in started at a tick. */
export interface EngineCountIn {
  /** Count-in clicks played before the song itself started. */
  clicks: number;
  /** Ms from one count-in click to the next. */
  stepMs: number;
}

/**
 * Test-only: runs alphaTab's real player (`AlphaSynth`, with an output that
 * plays nothing and no soundfont) on a score, seeks it to `startTick`,
 * starts it with the count-in on, and reports the metronome clicks it played
 * before the song's first position update. Public API only.
 */
export function engineCountIn(tex: string, startTick: number): EngineCountIn {
  const { midi } = scoreFromTex(tex);

  const sampleRate = 44100;
  const listeners = () => {
    const handlers: ((...args: number[]) => void)[] = [];
    return { on: (h: (...args: number[]) => void) => void handlers.push(h), off: () => {}, trigger: (...args: number[]) => handlers.forEach((h) => h(...args)) };
  };
  const sampleRequest = listeners();
  const samplesPlayed = listeners();
  let queued = 0;
  const output = {
    sampleRate,
    ready: listeners(),
    sampleRequest,
    samplesPlayed,
    open() {},
    play() {},
    pause() {},
    activate() {},
    resetSamples() {},
    destroy() {},
    addSamples: (samples: Float32Array) => void (queued += samples.length / 2),
    enumerateOutputDevices: async () => [],
    setOutputDevice: async () => {},
    getOutputDevice: async () => null,
  };
  const synth = new at.synth.AlphaSynth(output as unknown as ConstructorParameters<typeof at.synth.AlphaSynth>[0], 500);
  synth.midiEventsPlayedFilter = [at.midi.MidiEventType.AlphaTabMetronome];
  synth.loadMidiFile(midi);
  synth.tickPosition = startTick;
  synth.countInVolume = 1;

  let songStarted = false;
  let clicks = 0;
  let stepMs = 0;
  synth.positionChanged.on((e) => {
    if (!e.isSeek) songStarted = true;
  });
  synth.midiEventsPlayed.on((e) => {
    if (songStarted) return;
    for (const event of e.events) {
      clicks++;
      stepMs = (event as at.midi.AlphaTabMetronomeEvent).metronomeDurationInMilliseconds;
    }
  });
  synth.play();
  // Each round asks for one buffer and reports it played, as an audio output would.
  for (let round = 0; round < 10_000 && !songStarted; round++) {
    queued = 0;
    sampleRequest.trigger();
    if (queued === 0) break;
    samplesPlayed.trigger(queued);
  }
  return { clicks, stepMs };
}

/**
 * A one-beat pickup in 4/4 (bar 1), then bars 2 (4/4) and 3 (3/4) played
 * twice, then bar 4 (4/4), at 120 bpm. Playback order with start ticks:
 * 1 @0, 2 @960, 3 @4800, 2 @7680, 3 @11520, 4 @14400 (ends 18240).
 */
export const PICKUP_AND_REPEAT_TEX =
  '\\tempo 120 . \\ac 0.4.4 | \\ro 0.4.4 2.4.4 3.4.4 5.4.4 | \\rc 2 \\ts 3 4 0.4.4 2.4.4 3.4.4 | \\ts 4 4 0.4.4 2.4.4 3.4.4 5.4.4';
