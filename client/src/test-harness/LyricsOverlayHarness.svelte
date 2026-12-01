<script lang="ts">
  import { onMount } from 'svelte';
  import { createLyricsOverlay } from '../lyrics/lyrics-overlay';
  import {
    lyricsTickerAnchor,
    lyricsTickerFontSize,
    lyricsTickerPosition,
    lyricsTickerScroll,
    lyricsVisible,
    measureBarLine,
    measureBarNumber,
  } from '../preferences/preferences';
  import type { Syllable } from '../lyrics/lyrics-beat-walk';
  import type { AlphaTabApi } from '@coderline/alphatab';

  // Defaults are the fixture every existing overlay spec asserts against;
  // a spec can pass its own syllables/measures (e.g. a wordless measure).
  export let lines: Syllable[][] = [
    [
      { text: 'When', tickPosition: 0 },
      { text: 'you', tickPosition: 100 },
      { text: 'were', tickPosition: 200 },
    ],
    [
      { text: 'here', tickPosition: 400 },
      { text: 'before', tickPosition: 500 },
    ],
  ];
  // Measure boundaries at ticks 0 (measure 1, before "When") and 300
  // (measure 2, between "were" tick 200 and "here" tick 400) — used by
  // the measure-markers CT spec to assert marker DOM position.
  export let measures: { tick: number; number: number }[] = [
    { tick: 0, number: 1 },
    { tick: 300, number: 2 },
  ];

  // lyrics-ticker-scroll-modes: the anchor, omitted, is the stored
  // preference, as in the app. The scroll style defaults to `constant`
  // here, not the app's `glide` default: these specs drive the
  // step-by-step strip, and the glide band's motion needs a real player
  // (covered in horizontal-view.ct.spec.ts); mounted with `glide` here, a
  // spec can read the band's items only. Both are set as the stored
  // preference the overlay follows (preferences.ts).
  export let anchor: 'center' | 'left' | undefined = undefined;
  export let scroll: 'glide' | 'constant' | 'edge' | 'line' = 'constant';

  let container: HTMLDivElement;

  onMount(() => {

    let handler: ((e: { currentTick: number }) => void) | undefined;
    const fakeApi = {
      settings: { player: { scrollOffsetY: 0 } },
      playerPositionChanged: {
        on: (cb: (e: { currentTick: number }) => void) => {
          handler = cb;
        },
        off: () => {
          handler = undefined;
        },
      },
      // The glide band (horizontal-lyrics-band.ts) subscribes to this too.
      // Never fired here: a spec can read the band's items, not its motion.
      playerStateChanged: { on: () => {}, off: () => {} },
    } as unknown as AlphaTabApi;

    if (anchor) lyricsTickerAnchor.set(anchor);
    lyricsTickerScroll.set(scroll);
    const overlay = createLyricsOverlay(fakeApi, lines, container, { measures });
    (window as unknown as { __destroy: () => void }).__destroy = () => overlay.destroy();

    // Each hook sets the preference itself, which the overlay follows.
    (window as unknown as { __drive: (tick: number) => void }).__drive = (tick: number) => handler?.({ currentTick: tick });
    (window as unknown as { __setVisible: (visible: boolean) => void }).__setVisible = (visible: boolean) => lyricsVisible.set(visible);
    (window as unknown as { __setFontSize: (size: string) => void }).__setFontSize = (size: string) =>
      lyricsTickerFontSize.set(size as never);
    // Both parts of every marker at once; the specs that split them set
    // each part's stored key themselves.
    (window as unknown as { __setMeasureMarkersVisible: (visible: boolean) => void }).__setMeasureMarkersVisible = (visible: boolean) => {
      measureBarLine.set(visible);
      measureBarNumber.set(visible);
    };
    (window as unknown as { __setPosition: (position: string) => void }).__setPosition = (position: string) =>
      lyricsTickerPosition.set(position as never);
    (window as unknown as { __setAnchor: (anchor: string) => void }).__setAnchor = (value: string) => lyricsTickerAnchor.set(value as never);
    (window as unknown as { __setScroll: (scroll: string) => void }).__setScroll = (value: string) => lyricsTickerScroll.set(value as never);
  });
</script>

<div style="position: relative; width: 400px; height: 300px;" data-testid="engine-containers-stub">
  <div bind:this={container} class="lyrics-overlay-container" data-testid="overlay-container"></div>
</div>
