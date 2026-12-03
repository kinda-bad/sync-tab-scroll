<script lang="ts">
  import PlaybackStrip from '../components/PlaybackStrip.svelte';
  import type { BarTickMap } from '../playback/bar-tick';
  import { synthClock } from '../playback/song-clock';

  // Builds a 4/4 bar map with a synth clock from plain props (a clock's
  // functions can't cross the CT mount boundary), and records onSeek calls.
  let {
    order = [1, 2, 3, 4, 5, 6, 7, 8],
    bpm = 120,
    tick = 0,
    seekable = false,
    running = false,
    startMarkerBar = null,
    earlyStopTick = null,
    width = '800px',
  }: {
    order?: number[];
    bpm?: number;
    tick?: number;
    seekable?: boolean;
    running?: boolean;
    startMarkerBar?: number | null;
    earlyStopTick?: number | null;
    width?: string;
  } = $props();

  const BAR = 3840;
  const map: BarTickMap = $derived.by(() => {
    const plays = order.map((bar, i) => ({ bar, start: i * BAR, end: (i + 1) * BAR, beats: [0, 1, 2, 3].map((k) => i * BAR + k * 960), firstBeat: 1 }));
    const clock = synthClock({ masterBars: plays.map((p, i) => ({ start: p.start, end: p.end, tempoChanges: i === 0 ? [{ tick: 0, tempo: bpm }] : [] })) });
    return { plays, clock };
  });

  const seeks: number[] = [];
  (window as unknown as { __stripSeeks: number[] }).__stripSeeks = seeks;
</script>

<div style="width: {width}; position: relative;">
  <PlaybackStrip {map} {tick} {seekable} {running} {startMarkerBar} {earlyStopTick} onSeek={(t) => seeks.push(t)} />
</div>
