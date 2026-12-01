<script lang="ts">
  /**
   * The position strip (progress-strip-times-and-seek, ui.md Position
   * strip; brand.md Signature element): song position on the signature fill
   * (`.hazard-stripes led-marquee plain-fill`, each theme picks its own),
   * labeled with the current time, the song's length and the markers. For
   * the host while paused or stopped it seeks: hovering previews the nearest
   * beat, a click or tap seeks there, a drag previews and seeks on release.
   * Everything goes through the map's song clock, so the fill and every
   * time follow the recording in recording mode. During a pick from the tab
   * a press here only ends the pick (MeasurePickBanner cancels it on any
   * press outside the tab), and doesn't seek.
   */
  import { onDestroy } from 'svelte';
  import { barStartTick, type BarTickMap } from '../playback/bar-tick';
  import { formatSongTime } from '../playback/song-clock';
  import { describePosition, nearestBeatTick, positionLabel, type StripBeat } from '../playback/strip-position';
  import { stripLabelLayout, type StripChipInput, type StripChipKind } from '../playback/strip-layout';
  import { measurePick } from '../playback/measure-pick';

  let {
    map,
    tick,
    seekable,
    running,
    startMarkerBar,
    earlyStopTick,
    onSeek,
  }: {
    /** The loaded song's bar map; the strip needs its clock. */
    map: BarTickMap;
    /** The current playback tick (playback-position.ts). */
    tick: number;
    /** This participant is the host: the strip is a slider. */
    seekable: boolean;
    /** Playback is running: the host's slider is disabled. */
    running: boolean;
    startMarkerBar: number | null;
    earlyStopTick: number | null;
    onSeek: (tick: number) => void;
  } = $props();

  let width = $state(0);
  const chipWidths: Partial<Record<StripChipKind, number>> = $state({});
  let preview = $state<StripBeat | null>(null);
  let dragging = $state(false);

  // When the last pick from the tab ended (a performance.now() time). The
  // banner cancels a pick in the capture phase of the very press that lands
  // here, so by the time this strip sees the press the pick is already over;
  // a press created before the pick ended (event.timeStamp, same clock) is
  // that press, and only ends the pick.
  let pickEndedAt = -Infinity;
  let wasPicking = false;
  onDestroy(
    measurePick.subscribe((pick) => {
      if (wasPicking && pick === null) pickEndedAt = performance.now();
      wasPicking = pick !== null;
    }),
  );

  const clock = $derived(map.clock ?? null);
  const lengthMs = $derived(clock?.lengthMs ?? 0);
  const fraction = (ms: number) => (lengthMs > 0 ? Math.max(0, Math.min(1, ms / lengthMs)) : 0);
  const tickFraction = (t: number) => (clock ? fraction(clock.tickToMs(t)) : 0);

  const currentMs = $derived(clock ? clock.tickToMs(tick) : 0);
  const ratio = $derived(fraction(currentMs));
  const startTick = $derived(startMarkerBar !== null ? barStartTick(map, startMarkerBar) : null);
  const label = $derived(positionLabel(map, tick));
  const valueText = $derived(`${formatSongTime(currentMs)} of ${formatSongTime(lengthMs)}${label ? `, ${describePosition(label)}` : ''}`);
  const canSeek = $derived(seekable && !running && clock !== null);
  const previewText = $derived(preview && clock ? `${formatSongTime(clock.tickToMs(preview.tick))} · ${describePosition(preview)}` : null);

  // A chip's measured width, or a monospace estimate before it has rendered.
  const chipWidth = (kind: StripChipKind, text: string) => chipWidths[kind] || text.length * 6.5 + 10;

  const layout = $derived.by(() => {
    const chips: StripChipInput[] = [
      { kind: 'current', anchor: ratio * width, width: chipWidth('current', formatSongTime(currentMs)) },
      { kind: 'length', anchor: width, width: chipWidth('length', formatSongTime(lengthMs)) },
    ];
    if (startTick !== null) chips.push({ kind: 'start', anchor: tickFraction(startTick) * width, width: chipWidth('start', '0:00') });
    if (earlyStopTick !== null) chips.push({ kind: 'stop', anchor: tickFraction(earlyStopTick) * width, width: chipWidth('stop', '0:00') });
    if (preview && previewText) chips.push({ kind: 'preview', anchor: tickFraction(preview.tick) * width, width: chipWidth('preview', previewText) });
    return stripLabelLayout(width, chips);
  });

  function beatAt(event: PointerEvent): StripBeat | null {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    if (rect.width <= 0) return null;
    return nearestBeatTick(map, Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) * lengthMs);
  }

  function onpointerdown(event: PointerEvent) {
    if (!canSeek || event.button !== 0 || wasPicking || event.timeStamp <= pickEndedAt) return;
    dragging = true;
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    preview = beatAt(event);
  }
  function onpointermove(event: PointerEvent) {
    if (!canSeek || wasPicking) return;
    // A mouse previews on hover; touch and pen only while pressed (a drag).
    if (dragging || event.pointerType === 'mouse') preview = beatAt(event);
  }
  function onpointerup(event: PointerEvent) {
    if (!dragging) return;
    dragging = false;
    const target = canSeek ? beatAt(event) : null;
    if (event.pointerType !== 'mouse') preview = null;
    if (target) onSeek(target.tick);
  }
  function onpointercancel() {
    dragging = false;
    preview = null;
  }
  function onpointerleave(event: PointerEvent) {
    if (!dragging && event.pointerType === 'mouse') preview = null;
  }

  // The position strip can't be seekable while playing; drop a stale preview.
  $effect(() => {
    if (!canSeek) {
      preview = null;
      dragging = false;
    }
  });
</script>

<!-- The role is computed (a slider only for the host, and only then
     focusable), which the static a11y check can't follow. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div
  class="playback-strip"
  class:seekable={canSeek}
  bind:clientWidth={width}
  role={seekable ? 'slider' : 'progressbar'}
  tabindex={seekable ? 0 : undefined}
  aria-label="Song position"
  aria-valuemin={0}
  aria-valuemax={Math.round(lengthMs / 1000)}
  aria-valuenow={Math.floor(currentMs / 1000)}
  aria-valuetext={valueText}
  aria-disabled={seekable && running ? 'true' : undefined}
  {onpointerdown}
  {onpointermove}
  {onpointerup}
  {onpointercancel}
  {onpointerleave}
>
  <div class="strip-track hazard-stripes led-marquee plain-fill" style="--hazard-fill: {ratio}"></div>

  {#if startTick !== null}
    <span class="strip-tick tick-start" data-testid="strip-marker-start" style="left: {tickFraction(startTick) * 100}%" aria-hidden="true"></span>
  {/if}
  {#if earlyStopTick !== null}
    <span class="strip-tick tick-stop" data-testid="strip-marker-stop" style="left: {tickFraction(earlyStopTick) * 100}%" aria-hidden="true"></span>
  {/if}
  {#if preview}
    <span class="strip-ghost" style="left: {tickFraction(preview.tick) * 100}%" aria-hidden="true"></span>
  {/if}

  {#snippet chip(kind: StripChipKind, text: string, testid: string)}
    <span
      class="strip-chip chip-{kind}"
      data-testid={testid}
      bind:offsetWidth={chipWidths[kind]}
      style="left: {layout[kind]?.left ?? 0}px; visibility: {layout[kind]?.visible === false ? 'hidden' : 'visible'}"
      aria-hidden="true">{text}</span
    >
  {/snippet}

  {#if clock}
    {@render chip('length', formatSongTime(lengthMs), 'strip-length')}
    {#if startTick !== null}{@render chip('start', formatSongTime(clock.tickToMs(startTick)), 'strip-chip-start')}{/if}
    {#if earlyStopTick !== null}{@render chip('stop', formatSongTime(clock.tickToMs(earlyStopTick)), 'strip-chip-stop')}{/if}
    {@render chip('current', formatSongTime(currentMs), 'strip-current')}
    {#if previewText}{@render chip('preview', previewText, 'strip-preview')}{/if}
  {/if}
</div>

<style>
  .playback-strip {
    position: relative;
    height: var(--strip-height, 1.25rem);
    border: 1px solid var(--border);
    box-sizing: border-box;
    overflow: hidden;
    touch-action: none;
    user-select: none;
  }
  .playback-strip.seekable {
    cursor: pointer;
  }
  .playback-strip:focus-visible {
    outline: 2px solid var(--live);
    outline-offset: -2px;
  }

  .strip-track {
    height: 100%;
  }

  .strip-tick,
  .strip-ghost {
    position: absolute;
    top: 0;
    bottom: 0;
    pointer-events: none;
  }
  .strip-tick {
    width: 2px;
    margin-left: -1px;
    /* A --surface outline keeps a tick visible over a fill of its own color (brand.md). */
    box-shadow:
      1px 0 0 var(--surface),
      -1px 0 0 var(--surface);
  }
  .tick-start {
    background: var(--live);
  }
  .tick-stop {
    background: var(--riot);
  }
  .strip-ghost {
    width: 0;
    border-left: 1px dashed var(--ink);
  }

  .strip-chip {
    position: absolute;
    top: 2px;
    bottom: 2px;
    display: flex;
    align-items: center;
    padding: 0 0.25rem;
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    font-weight: 700;
    line-height: 1;
    white-space: nowrap;
    color: var(--ink);
    background: var(--surface);
    border: 1px solid var(--border);
    pointer-events: none;
  }
</style>
