import type { AlphaTabApi } from '@coderline/alphatab';
import * as atLib from '@coderline/alphatab';
import { get } from 'svelte/store';
import type { LyricsOverlay } from './lyrics-overlay';
import type { MeasureBoundary } from './lyrics-gap-timing';
import { layoutBandItems, xAtPosition, type BandAnchor } from './horizontal-lyrics-layout';
import { lastIndexAtOrBefore } from './last-index-at-or-before';
import { onChange } from '../preferences/persisted';
import { anyMeasureMarker, lyricsTickerFontSize, lyricsVisible, measureMarkers as measureMarkersPreference } from '../preferences/preferences';
import { TICKS_PER_QUARTER_NOTE } from '../playback/tempo-lookup';

export interface BandItem {
  text: string;
  /** Playback-timeline position: a tick (`unit: 'tick'`) or ms (`unit: 'ms'`). */
  at: number;
}

export interface HorizontalLyricsBandOptions {
  /** What `BandItem.at` counts: playback ticks (GP syllables) or ms (`.lrc` lines). */
  unit: 'tick' | 'ms';
  /** Measure boundaries (ticks), for the "Measure markers" preference and bar-line clearing. Tick unit only. */
  measures?: MeasureBoundary[];
  /**
   * The horizontal view's in-tab band, in the ticker's place: it follows the
   * ticker's "Font size" and "Show lyrics" preferences. The Lyrics part's
   * band (its only lyrics) and the paged ticker's glide band (inside the
   * ticker, which follows them itself) don't.
   */
  followTickerPreferences?: boolean;
}

/** Base spacing: about four characters of text per quarter note (or per half second of an `.lrc`). */
const EMS_PER_QUARTER = 4;
const MS_PER_QUARTER_EQUIVALENT = 500;
/** How far past the last position report the band keeps moving on its own (ms) before it holds. */
const MAX_EXTRAPOLATION_MS = 400;

/**
 * The horizontal view's lyrics band (ui.md Playback View, "Horizontal
 * view"; feature horizontal-scroll-view). Every item sits on one line at its
 * playback position (horizontal-lyrics-layout.ts), and the line moves right
 * to left so each item's left edge reaches the playhead exactly when it is
 * sung. It follows the playback order like the ticker does, so a repeat
 * sings forward, never back. Motion is per animation frame, extrapolated
 * from alphaTab's position reports at their measured rate, so the band
 * glides rather than stepping each time a report arrives. It follows the
 * "Measure markers" preference (and, as the in-tab band, the ticker's)
 * itself, so its owner only destroys it.
 */
export function createHorizontalLyricsBand(
  api: AlphaTabApi,
  items: BandItem[],
  container: HTMLElement,
  options: HorizontalLyricsBandOptions,
): LyricsOverlay {
  const band = document.createElement('div');
  band.className = 'hview-lyrics';
  if (options.followTickerPreferences) {
    band.dataset.lyricsSize = get(lyricsTickerFontSize);
    if (!get(lyricsVisible)) band.style.display = 'none';
  }
  container.appendChild(band);

  const track = document.createElement('div');
  track.className = 'hview-lyrics-track';
  band.appendChild(track);

  const spans = items.map((item) => {
    const span = document.createElement('span');
    span.className = 'lyric-syllable hview-lyrics-item';
    span.textContent = item.text;
    track.appendChild(span);
    return span;
  });

  const measures = options.unit === 'tick' ? (options.measures ?? []) : [];
  const markerEls = measures.map((measure) => {
    const marker = document.createElement('span');
    marker.className = 'hview-lyrics-marker';
    const number = document.createElement('span');
    number.className = 'lyrics-measure-marker-number';
    number.textContent = String(measure.number);
    marker.appendChild(number);
    track.appendChild(marker);
    return marker;
  });
  // The marker element is itself the bar line (its background); the
  // `--no-line` modifier hides that, leaving just the number
  // (ui.md "Measure markers": two settings).
  let measureMarkers = get(measureMarkersPreference);
  const applyMarkerVisibility = () => {
    // Bar numbers get their own rail above the words (horizontal-view.css).
    band.classList.toggle('hview-lyrics--bar-numbers', measures.length > 0 && measureMarkers.barNumber);
    markerEls.forEach((el) => {
      el.style.display = anyMeasureMarker(measureMarkers) ? '' : 'none';
      el.classList.toggle('hview-lyrics-marker--no-line', !measureMarkers.barLine);
      (el.firstElementChild as HTMLElement).style.display = measureMarkers.barNumber ? '' : 'none';
    });
  };
  applyMarkerVisibility();

  let pxPerUnit = 0;
  let anchors: BandAnchor[] = [];

  function layout(): void {
    const fontPx = parseFloat(getComputedStyle(band).fontSize) || 16;
    const unitsPerQuarter = options.unit === 'tick' ? TICKS_PER_QUARTER_NOTE : MS_PER_QUARTER_EQUIVALENT;
    pxPerUnit = (fontPx * EMS_PER_QUARTER) / unitsPerQuarter;
    const widths = spans.map((span) => span.getBoundingClientRect().width);
    const xs = layoutBandItems(
      items.map((item, i) => ({ at: item.at, width: widths[i] })),
      pxPerUnit,
      fontPx * 0.5,
    );
    anchors = items.map((item, i) => ({ at: item.at, x: xs[i] }));
    spans.forEach((span, i) => (span.style.left = `${xs[i]}px`));
    markerEls.forEach((el, i) => (el.style.left = `${xAtPosition(anchors, measures[i].tick, pxPerUnit)}px`));
  }

  // Highlight: the last item at or before the position, cleared at each bar
  // line until that bar's first item starts — the ticker's own rule (ui.md
  // "Bar-line clearing").
  let activeIndex = -1;
  let currentMeasure = -1;
  function updateHighlight(position: number): void {
    const index = lastIndexAtOrBefore(items, (item) => item.at, position);
    const measure = lastIndexAtOrBefore(measures, (m) => m.tick, position);
    if (measure !== currentMeasure) {
      if (currentMeasure >= 0) markerEls[currentMeasure].classList.remove('lyrics-measure-marker--current');
      if (measure >= 0) markerEls[measure].classList.add('lyrics-measure-marker--current');
      currentMeasure = measure;
    }
    if (index !== activeIndex) {
      if (activeIndex >= 0) spans[activeIndex].classList.remove('at-highlight');
      activeIndex = index;
    }
    const stale = currentMeasure >= 0 && activeIndex >= 0 && items[activeIndex].at < measures[currentMeasure].tick;
    if (activeIndex >= 0) spans[activeIndex].classList.toggle('at-highlight', !stale);
  }

  let shown = 0;
  function show(position: number): void {
    shown = position;
    track.style.transform = `translateX(${-xAtPosition(anchors, position, pxPerUnit)}px)`;
    updateHighlight(position);
  }

  // Position reports and their measured rate (units per wall-clock ms).
  let lastAt = 0;
  let lastNow = 0;
  let rate = 0;
  let playing = false;
  let frame = 0;

  const positionOf = (e: atLib.synth.PositionChangedEventArgs) => (options.unit === 'tick' ? e.currentTick : e.currentTime);

  const onPosition = (e: atLib.synth.PositionChangedEventArgs) => {
    const at = positionOf(e);
    const now = performance.now();
    const elapsed = now - lastNow;
    if (playing && !e.isSeek && lastNow > 0 && at >= lastAt && elapsed > 5 && elapsed < 1000) {
      const measured = (at - lastAt) / elapsed;
      rate = rate > 0 ? rate * 0.7 + measured * 0.3 : measured;
    }
    lastAt = at;
    lastNow = now;
    // A seek, or a report while not playing, places the band exactly; while
    // playing the frame loop below moves it, never backward for a report
    // that lands just behind its own estimate.
    if (!playing || e.isSeek || Math.abs(at - shown) > rate * 1000) show(at);
  };

  function tickFrame(): void {
    if (!playing) return;
    const ahead = Math.min(performance.now() - lastNow, MAX_EXTRAPOLATION_MS);
    show(Math.max(shown, lastAt + rate * ahead));
    frame = requestAnimationFrame(tickFrame);
  }

  const onState = (e: atLib.synth.PlayerStateChangedEventArgs) => {
    const nowPlaying = e.state === atLib.synth.PlayerState.Playing;
    if (nowPlaying === playing) return;
    playing = nowPlaying;
    cancelAnimationFrame(frame);
    if (playing) {
      lastNow = performance.now();
      frame = requestAnimationFrame(tickFrame);
    } else {
      show(lastAt);
    }
  };

  api.playerPositionChanged.on(onPosition);
  api.playerStateChanged.on(onState);

  layout();
  show(0);

  const onResize = () => {
    layout();
    show(shown);
  };
  window.addEventListener('resize', onResize);
  // Also when the band itself changes size without a window resize: shown
  // after being hidden (laid out at zero width), or its strip's font step
  // changed (the paged view's Smooth ticker, lyrics-overlay.ts).
  let lastWidth = band.clientWidth;
  let lastFont = getComputedStyle(band).fontSize;
  const sizeObserver = new ResizeObserver(() => {
    const width = band.clientWidth;
    const font = getComputedStyle(band).fontSize;
    if (width === lastWidth && font === lastFont) return;
    lastWidth = width;
    lastFont = font;
    onResize();
  });
  sizeObserver.observe(band);

  const unsubscribers = [
    onChange(measureMarkersPreference, (markers) => {
      measureMarkers = markers;
      applyMarkerVisibility();
    }),
  ];
  if (options.followTickerPreferences) {
    unsubscribers.push(
      onChange(lyricsVisible, (visible) => {
        band.style.display = visible ? '' : 'none';
      }),
      onChange(lyricsTickerFontSize, (size) => {
        band.dataset.lyricsSize = size;
        onResize();
      }),
    );
  }

  return {
    destroy() {
      for (const unsubscribe of unsubscribers) unsubscribe();
      playing = false;
      cancelAnimationFrame(frame);
      api.playerPositionChanged.off(onPosition);
      api.playerStateChanged.off(onState);
      window.removeEventListener('resize', onResize);
      sizeObserver.disconnect();
      band.remove();
    },
  };
}
