<script lang="ts">
  import type * as at from '@coderline/alphatab';
  import BeatWidget from '../components/BeatWidget.svelte';
  import { barTickMapFromScore } from '../playback/bar-tick';
  import { beatAtTick, beatDurationMs as beatDuration } from '../playback/beat-clock';

  // CT harness (T007): props are serializable; the fake score (same shape
  // as beat-clock.test.ts's fixtures) and its bar map are built here so
  // tests can assert count values at known ticks through the REAL
  // beat-clock derivation. Bars are x/4; `pickup` marks one shorter than
  // its time signature.
  export let tick: number = 0;
  export let bars: { durationTicks: number; numerator: number; pickup?: boolean }[] = [{ durationTicks: 3840, numerator: 4 }];
  export let tempo: number = 120;
  export let countInEnabled: boolean = false;
  export let metronomeOn: boolean = false;
  export let phase: 'count-in' | 'playing' | 'idle' = 'idle';
  /** Count-in beat override: during a real count-in there is no tick advance, the scheduler supplies the 1..beatCount beat index directly. */
  export let countInBeat: number | null = null;

  $: score = {
    tempo,
    masterBars: bars.map((b, index) => ({
      index,
      start: bars.slice(0, index).reduce((sum, earlier) => sum + earlier.durationTicks, 0),
      isAnacrusis: b.pickup ?? false,
      timeSignatureNumerator: b.numerator,
      timeSignatureDenominator: 4,
      tempoAutomations: [],
      calculateDuration: () => b.durationTicks,
    })),
  } as unknown as at.model.Score;

  $: map = barTickMapFromScore(score);
  $: position = beatAtTick(map, tick);
  $: beatMs = beatDuration(map, score, tick);
</script>

<!-- Wrapper div: Playwright CT's component locator only matches DESCENDANTS
     of the mounted root, and without this the widget's own outer div IS the
     root — making getByTestId('beat-widget') unfindable while its children
     still matched. -->
<div data-testid="beat-widget-harness">
  <BeatWidget
    {countInEnabled}
    {metronomeOn}
    {phase}
    beatInBar={phase === 'count-in' && countInBeat !== null ? countInBeat : position.beatInBar}
    beatCount={position.beatCount}
    barNumber={position.barNumber}
    beatDurationMs={beatMs}
  />
</div>
