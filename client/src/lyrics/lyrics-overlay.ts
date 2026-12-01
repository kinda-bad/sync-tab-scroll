import type { AlphaTabApi } from '@coderline/alphatab';
import type * as at from '@coderline/alphatab';
import type { Syllable } from './lyrics-beat-walk';
import type { MeasureBoundary } from './lyrics-gap-timing';
import { get } from 'svelte/store';
import { createHorizontalLyricsBand } from './horizontal-lyrics-band';
import { lastIndexAtOrBefore } from './last-index-at-or-before';
import { syllableBandItem, syllableDisplayText } from './lyric-line-text';
import { onChange } from '../preferences/persisted';
import {
  anyMeasureMarker,
  lyricsTickerAnchor,
  lyricsTickerFontSize,
  lyricsTickerPosition,
  lyricsTickerScroll,
  lyricsVisible,
  measureMarkers as measureMarkersPreference,
  type LyricsTickerAnchor,
  type LyricsTickerScroll,
} from '../preferences/preferences';

/**
 * A lyrics display the engine mounted: the in-tab ticker, or either
 * horizontal lyrics band. Each follows its own preferences (preferences.ts)
 * by subscribing to them, so the only thing its owner does is tear it down.
 */
export interface LyricsOverlay {
  destroy(): void;
}

export interface LyricsOverlayOptions {
  /** Measure-boundary tick data (lyrics-gap-timing.ts's playbackMeasureBoundaries), for the "Measure markers" preference (T003/T004). Omitted/empty means no markers ever render. */
  measures?: MeasureBoundary[];
}

/**
 * Where a left-anchored syllable sits, as a fraction of the strip's width:
 * near the left edge, with room for the word just sung.
 */
const LEFT_ANCHOR = 0.15;
/** Edge scrolling pages once the highlight comes within this fraction of the strip's width of an edge. */
const EDGE_MARGIN = 0.1;
/** Whole-line mode's strip height is capped at this fraction of the viewport's height (sizeLineStrip). */
const MAX_STRIP_FRACTION = 1 / 3;
/** The smallest size a line is shrunk to, to keep the strip under its cap. */
const MIN_LINE_SCALE = 0.5;
/** Each shrink of a line multiplies its size by this. */
const LINE_SCALE_STEP = 0.85;
/** Shrinks it takes one line to get from full size to MIN_LINE_SCALE. */
const MAX_LINE_SHRINKS = Math.ceil(Math.log(MIN_LINE_SCALE) / Math.log(LINE_SCALE_STEP));

/**
 * The in-tab lyrics overlay (ui.md): highlights the syllable being played
 * right now, using brand.md's `.at-highlight` active/base color roles.
 * Driven by `api.playerPositionChanged` (tick position) compared against
 * the flat syllable stream from lyrics-beat-walk.ts, already placed on
 * the playback timeline by the caller (`unrollSyllables`, so a repeated
 * bar's syllables appear once per pass), not alphaTab's own
 * per-beat SVG groups — toggle-able independent of which track is
 * currently rendered, since the lyrics-bearing track need not be the one
 * on screen (infrastructure.md).
 */
export function createLyricsOverlay(
  api: AlphaTabApi,
  lines: Syllable[][],
  container: HTMLElement,
  options: LyricsOverlayOptions = {},
): LyricsOverlay {
  const flat = lines.flat();
  // The song's own lines (lyrics-ticker-scroll-modes whole-line mode):
  // line index of each syllable in `flat`.
  const lineOf: number[] = lines.flatMap((line, li) => line.map(() => li));
  let anchor: LyricsTickerAnchor = get(lyricsTickerAnchor);
  let scroll: LyricsTickerScroll = get(lyricsTickerScroll);
  // The line whole-line mode shows: the active syllable's, or the next one's
  // from the start of an empty bar.
  let shownLine = 0;
  const overlay = document.createElement('div');
  overlay.className = 'lyrics-overlay';
  // T006 (feedback F007): the step's rem value is no longer set inline
  // (an inline custom property would beat any media query) — the step is
  // carried as a data attribute and lyrics.css maps it to a rem value,
  // with a >=1024px desktop override scaling the four steps up ~1.75x.
  overlay.dataset.lyricsSize = get(lyricsTickerFontSize);
  // T005 (lyrics-ticker-position-preference): the ticker fixes to the top
  // or bottom of the viewport per the personal preference — a class toggle
  // (lyrics.css `.lyrics-overlay--top`), bottom being the class-less default.
  overlay.classList.toggle('lyrics-overlay--top', get(lyricsTickerPosition) === 'top');
  // Show lyrics (Settings › Lyrics): hidden from the first paint when off.
  if (!get(lyricsVisible)) overlay.style.display = 'none';
  function applyModeClasses(): void {
    overlay.classList.toggle('lyrics-overlay--glide', scroll === 'glide');
    overlay.classList.toggle('lyrics-overlay--line', scroll === 'line');
    overlay.classList.toggle('lyrics-overlay--anchor-left', anchor === 'left');
  }
  applyModeClasses();
  container.appendChild(overlay);

  const track = document.createElement('div');
  track.className = 'lyrics-track';
  overlay.appendChild(track);

  // Pre-singing placeholder (plan-lyrics-pre-singing-2026-07-04.md): shown
  // centered and highlighted from the very first paint, before any real
  // syllable has activated — replaces the old left-aligned/uncentered
  // natural position that read as a jump once the first syllable snapped
  // to center. One-way: once a real syllable activates, this is hidden
  // permanently (T006), never shown again even across a mid-song pause.
  const placeholder = document.createElement('span');
  placeholder.className = 'lyric-syllable lyrics-placeholder';
  placeholder.textContent = '… ';
  track.appendChild(placeholder);

  // A word's syllables share a `.lyrics-word` wrapper, so a wrapping line
  // breaks between words, not inside one ("se-" / "cret" on two rows,
  // owner report 2026-11-30), unless in line mode a word is wider than a
  // whole row by itself (lyrics.css). A syllable ending in `-` continues
  // into the next one on the same line. Its syllables sit flush, with the
  // `-` left off, so the word reads whole (owner request 2026-11-30).
  const wordOf: HTMLElement[] = [];
  const words: HTMLElement[] = [];
  // Each word's line (all its syllables share one).
  const wordLine: number[] = [];
  let word: HTMLElement | null = null;
  // Whether syllable `i` continues into the next syllable, as one word:
  // it carries a continuation `-` (one syllableDisplayText drops, so not a
  // standalone `-`) and the next syllable is on the same line.
  const continuesWord = (i: number): boolean =>
    i >= 0 && syllableDisplayText(flat[i].text) !== flat[i].text && lineOf[i + 1] === lineOf[i];
  const spans: HTMLSpanElement[] = flat.map((syllable, i) => {
    if (!word || !continuesWord(i - 1)) {
      word = document.createElement('span');
      word.className = 'lyrics-word';
      track.appendChild(word);
      words.push(word);
      wordLine.push(lineOf[i]);
    }
    const span = document.createElement('span');
    span.className = 'lyric-syllable';
    // The space goes after a word's last syllable only, so the word's
    // text is whole too.
    span.textContent = syllableDisplayText(syllable.text) + (continuesWord(i) ? '' : ' ');
    word.appendChild(span);
    wordOf.push(word);
    return span;
  });
  // Where to insert something that goes just before syllable `i`: before
  // its word when it starts the word (so a row can break there), else
  // inside the word, before the syllable.
  function insertBeforeSyllable(el: HTMLElement, i: number): void {
    if (i < 0) {
      track.appendChild(el);
    } else if (wordOf[i].firstChild === spans[i]) {
      track.insertBefore(el, wordOf[i]);
    } else {
      wordOf[i].insertBefore(el, spans[i]);
    }
  }

  // Whole-line mode shows the next line too, on its own row below the
  // current one, so the singer can read ahead (owner request 2026-11-30).
  // A row break sits before each line's first syllable (markers inserted
  // below land between it and that syllable, so they start the new row);
  // only the one opening the next line is displayed.
  const lineBreaks = new Map<number, HTMLElement>();
  flat.forEach((_, i) => {
    if (i === 0 || lineOf[i] === lineOf[i - 1]) return;
    const br = document.createElement('span');
    br.className = 'lyrics-line-break';
    br.style.display = 'none';
    insertBeforeSyllable(br, i);
    lineBreaks.set(lineOf[i], br);
  });
  // The lines that have syllables, in order (lineOf never decreases).
  const songLines = [...new Set(lineOf)];
  // The line after `line` that has syllables, or -1 for the last.
  function nextLineAfter(line: number): number {
    return songLines.find((l) => l > line) ?? -1;
  }

  // Measure markers (T003, ui.md "Measure markers" preference): inserted
  // into `track`'s child sequence at the correct tick-sorted position
  // relative to the syllable spans — mirroring full-lyrics-sheet.ts's
  // gap-dot/gap-drain insertion pattern for the full lyric sheet, applied
  // here to the ticker. Deliberately NOT added to `flat`/`spans`: those
  // arrays stay syllable-only so activeIndex/updateActiveSyllable/
  // centerActiveSyllable's indexing is entirely unaffected by markers
  // existing or not.
  // The line each marker shows with in whole-line mode: the line of the
  // syllable it sits before (the last line when it trails every syllable).
  const markerLine: number[] = [];
  const markerEls: HTMLElement[] = (options.measures ?? []).map((measure) => {
    const marker = document.createElement('span');
    marker.className = 'lyrics-measure-marker';
    marker.style.display = 'none';

    const line = document.createElement('span');
    line.className = 'lyrics-measure-marker-line';
    marker.appendChild(line);

    const number = document.createElement('span');
    number.className = 'lyrics-measure-marker-number';
    number.textContent = String(measure.number);
    marker.appendChild(number);
    // An empty bar's minimum width fits its own number (lyrics.css).
    marker.style.setProperty('--digits', String(String(measure.number).length));

    // First syllable at or after this measure's start tick — insert the
    // marker directly before it, so a measure starting exactly on a
    // syllable's own tick (e.g. measure 1 at tick 0, same as the first
    // syllable) still reads as "ahead of" that syllable, not after it. No
    // match means the marker belongs after every syllable (end of the
    // track).
    const beforeIndex = flat.findIndex((s) => s.tickPosition >= measure.tick);
    insertBeforeSyllable(marker, beforeIndex);
    markerLine.push(beforeIndex >= 0 ? lineOf[beforeIndex] : lines.length - 1);

    return marker;
  });

  // Measures in playback order (ui.md "Measure markers"): the word
  // highlight clears at each bar line (below).
  const measures = options.measures ?? [];
  // Which measures start at least one syllable: measure i spans
  // [measures[i].tick, measures[i + 1].tick). One that starts none is an
  // empty bar, which the strip centers on entry (below).
  const measureStartsSyllable = measures.map((measure, i) => {
    const end = measures[i + 1]?.tick ?? Infinity;
    return flat.some((s) => s.tickPosition >= measure.tick && s.tickPosition < end);
  });

  let measureMarkers = get(measureMarkersPreference);

  // Smooth (glide) mode, the default (lyrics-ticker-scroll-modes, user
  // 2026-11-28: "make the lyrics ticker on the original view use the same
  // thing" as the horizontal view's band): the horizontal view's lyrics band
  // fills the strip, its words gliding past a fixed line a quarter of the way
  // in, each reaching it as it is sung. The step-by-step track stays in the
  // strip, hidden and idle, only so the strip keeps the height its text
  // needs (the top-position reserve and the bottom padding follow that
  // height). The Anchor setting doesn't apply: the line sits where the
  // horizontal view's playhead does, so three quarters of the strip shows
  // what's coming.
  let glideBand: LyricsOverlay | null = null;
  let glidePlayhead: HTMLElement | null = null;
  function applyGlide(): void {
    const want = scroll === 'glide';
    if (want && !glideBand) {
      glideBand = createHorizontalLyricsBand(
        api,
        flat.map(syllableBandItem),
        overlay,
        { unit: 'tick', measures, compressWordlessBars: true },
      );
      glidePlayhead = document.createElement('div');
      glidePlayhead.className = 'lyrics-glide-playhead';
      overlay.appendChild(glidePlayhead);
    } else if (!want && glideBand) {
      glideBand.destroy();
      glideBand = null;
      glidePlayhead?.remove();
      glidePlayhead = null;
    }
  }

  let activeIndex = -1;
  let currentMeasure = -1;

  // Which syllables and markers are displayed: all of them, except in
  // whole-line mode, where only the shown line's and, dimmed on the row
  // below, the next line's. The pre-singing
  // placeholder shows until the first syllable, in every mode, and never
  // again after it (one-way, even after a seek back).
  // `current` and `hasSung` default to the live playback state; the
  // line-mode sizer passes its own, so measuring never touches that state.
  let sung = false;
  function applyVisibility(current = shownLine, hasSung = sung): void {
    const lineMode = scroll === 'line';
    const nextLine = lineMode ? nextLineAfter(current) : -1;
    const shows = (line: number) => !lineMode || line === current || line === nextLine;
    spans.forEach((span, i) => {
      span.style.display = shows(lineOf[i]) ? '' : 'none';
      span.classList.toggle('lyric-syllable--next', lineMode && lineOf[i] === nextLine);
    });
    // A hidden word's wrapper goes too, or it would still take the track's gap.
    words.forEach((w, i) => {
      w.style.display = shows(wordLine[i]) ? '' : 'none';
    });
    lineBreaks.forEach((br, line) => {
      br.style.display = lineMode && line === nextLine ? '' : 'none';
    });
    markerEls.forEach((el, i) => {
      el.style.display = anyMeasureMarker(measureMarkers) && shows(markerLine[i]) ? '' : 'none';
      el.classList.toggle('lyrics-measure-marker--next', lineMode && markerLine[i] === nextLine);
      (el.querySelector('.lyrics-measure-marker-line') as HTMLElement).style.display = measureMarkers.barLine ? '' : 'none';
      (el.querySelector('.lyrics-measure-marker-number') as HTMLElement).style.display = measureMarkers.barNumber ? '' : 'none';
      // An empty bar's marker keeps a minimum width (lyrics.css) while bar
      // numbers are shown, so its number doesn't sit on the next bar's.
      el.classList.toggle('lyrics-measure-marker--empty', !measureStartsSyllable[i] && measureMarkers.barNumber);
    });
    placeholder.style.display = hasSung ? 'none' : '';
    // Bar numbers sit in their own rail above the words (lyrics.css), which
    // the strip only makes room for while they're shown.
    overlay.classList.toggle('lyrics-overlay--bar-numbers', measureMarkers.barNumber);
  }
  applyVisibility();

  // Whole-line mode's steady height (owner request 2026-11-30): the strip's
  // height varied with each line's row count, and at the top position that
  // moved the tab up and down mid-song. Instead every current-and-next pair
  // is laid out once, and the strip keeps the tallest pair's height for the
  // whole song, so the tab only moves on a resize or a settings change. The
  // height, padding included, is capped at a third of the viewport: a pair
  // that would go past it has its lines shown smaller, a step at a time,
  // whichever is wider at the moment (neither below half), the rest unchanged.
  // Measured with the current line all bold, as wide as it gets: the sung
  // syllable is bold, and its extra width must not add a row mid-song.
  const lineScale = new Map<number, number>();
  function setLineScale(line: number, scale: number): void {
    lineScale.set(line, scale);
    spans.forEach((span, i) => {
      if (lineOf[i] === line) span.style.setProperty('--line-scale', String(scale));
    });
    markerEls.forEach((el, i) => {
      if (markerLine[i] === line) el.style.setProperty('--line-scale', String(scale));
    });
  }
  // The total width of a shown line's syllables as laid out now.
  function laidOutWidth(line: number): number {
    return spans.reduce((sum, span, i) => (lineOf[i] === line ? sum + span.getBoundingClientRect().width : sum), 0);
  }
  // The strip width the last sizing ran at, so the resize handler and
  // stripObserver (below) don't both size the strip for one width change.
  let sizedWidth = 0;
  function sizeLineStrip(): void {
    sizedWidth = overlay.getBoundingClientRect().width;
    track.style.minHeight = '';
    if (scroll !== 'line' || songLines.length === 0 || overlay.style.display === 'none') return;
    if (sizedWidth === 0) return;
    // The cap is on the whole strip: the track plus the strip's own padding
    // (read from its style: the strip's min-height can add empty space too).
    const style = getComputedStyle(overlay);
    const chrome =
      parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) + parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
    const cap = document.documentElement.clientHeight * MAX_STRIP_FRACTION - chrome;
    overlay.classList.add('lyrics-overlay--measuring');
    // The track's height with `line` current (and the placeholder before it,
    // before singing).
    const heightWith = (line: number, beforeSinging: boolean): number => {
      applyVisibility(line, !beforeSinging);
      return track.getBoundingClientRect().height;
    };
    const pairHeight = (line: number, k: number): number =>
      Math.max(heightWith(line, false), k === 0 ? heightWith(line, true) : 0);
    for (const line of songLines) setLineScale(line, 1);
    // Each pass shrinks one line of every over-tall pair; a pair may need
    // both of its lines taken all the way down.
    for (let pass = 0; pass < 2 * MAX_LINE_SHRINKS; pass++) {
      let shrunk = false;
      songLines.forEach((line, k) => {
        if (pairHeight(line, k) <= cap) return;
        // Shrink whichever of the two takes more room (by laid-out text
        // width) and can still shrink.
        const candidates = [line, nextLineAfter(line)].filter((l) => l >= 0 && lineScale.get(l)! > MIN_LINE_SCALE);
        if (candidates.length === 0) return;
        const target = candidates.reduce((a, b) => (laidOutWidth(b) > laidOutWidth(a) ? b : a));
        setLineScale(target, Math.max(MIN_LINE_SCALE, lineScale.get(target)! * LINE_SCALE_STEP));
        shrunk = true;
      });
      if (!shrunk) break;
    }
    // Measured once the sizes are final.
    const tallest = Math.max(...songLines.map(pairHeight));
    overlay.classList.remove('lyrics-overlay--measuring');
    applyVisibility();
    track.style.minHeight = `${Math.ceil(tallest)}px`;
  }
  sizeLineStrip();
  // Re-sized when the strip's width changes (a rotation, the desktop
  // breakpoint; stripObserver, below) and once the web font has loaded,
  // since either rewraps.
  let destroyed = false;
  void document.fonts?.ready.then(() => {
    if (!destroyed) sizeLineStrip();
  });

  // Rect-based (not offsetLeft/clientWidth-based): those turned out to
  // disagree with real screen position by exactly `.lyrics-overlay`'s
  // padding-left whenever the always-present (sometimes display:none)
  // placeholder is track's first child, even while hidden — root cause
  // not fully pinned to a specific spec behavior, but rect-based math is
  // correct regardless of the mechanism. Backs out the span's *current*
  // untransformed position using the *live* computed transform (not a
  // JS-tracked "last commanded target") so this is correct even if called
  // again before a previous transition has visually settled — the
  // computed value mid-transition is the actual current interpolated
  // state, unlike a remembered target.
  // The anchor point in screen coordinates: the strip's center, or near
  // its left edge (lyrics-ticker-scroll-modes).
  function anchorX(): number {
    const overlayRect = overlay.getBoundingClientRect();
    return overlayRect.left + overlayRect.width * (anchor === 'left' ? LEFT_ANCHOR : 0.5);
  }
  function placeAt(untransformedX: number): void {
    track.style.transform = `translateX(${anchorX() - untransformedX}px)`;
  }
  function untransformedLeft(el: HTMLElement): number {
    return el.getBoundingClientRect().left - new DOMMatrix(getComputedStyle(track).transform).m41;
  }
  // The point of an element that goes on the anchor: its center when
  // centered, its left edge when left-anchored.
  function anchorPointOf(el: HTMLElement): number {
    const left = untransformedLeft(el);
    return anchor === 'left' ? left : left + el.getBoundingClientRect().width / 2;
  }
  function nearEdge(el: HTMLElement): boolean {
    const r = el.getBoundingClientRect();
    const o = overlay.getBoundingClientRect();
    const margin = o.width * EDGE_MARGIN;
    return r.right > o.right - margin || r.left < o.left;
  }
  // Moves the strip to follow the highlight. `force` re-anchors even in
  // edge mode (first paint, resize, a settings change); otherwise edge mode
  // moves only when the highlight nears an edge, then pages it to the
  // anchor. Whole-line mode never translates: the line is laid out in the
  // strip (centered or left-aligned per the anchor, wrapping if long).
  function followHighlight(force: boolean): void {
    if (scroll === 'line') {
      track.style.transform = '';
      applyVisibility();
      return;
    }
    if (centeredEmptyMeasure !== null) {
      centerEmptyMeasure(centeredEmptyMeasure);
      return;
    }
    const activeSpan = activeIndex < 0 ? placeholder : spans[activeIndex];
    if (scroll === 'edge' && !force && !nearEdge(activeSpan)) return;
    placeAt(anchorPointOf(activeSpan));
  }
  function centerActiveSyllable(): void {
    followHighlight(true);
  }
  // Empty bars (user feedback 2026-11-27: "center empty measures when they
  // are entered so we can see words coming after a long break"): entering a
  // bar with no syllable start moves that bar to the anchor: its marker when
  // markers are shown, otherwise the boundary before the next word. The
  // words after the break then sit just past the anchor. Held until the next
  // syllable starts. Edge mode moves here too (a break is the natural moment
  // to page); whole-line mode shows the next line instead.
  let centeredEmptyMeasure: number | null = null;
  function centerEmptyMeasure(measure: number): void {
    if (scroll === 'line') {
      if (activeIndex + 1 < flat.length) shownLine = lineOf[activeIndex + 1];
      applyVisibility();
      return;
    }
    const marker = markerEls[measure];
    if (anyMeasureMarker(measureMarkers) && marker) {
      placeAt(anchorPointOf(marker));
      return;
    }
    const next = spans[activeIndex + 1];
    if (next) placeAt(untransformedLeft(next));
  }

  // T003 (feedback F005): the guard against a `tickPosition === 0` entry
  // flipping active before a genuine playerPositionChanged event arrives is
  // already structurally satisfied here — `activeIndex` starts at -1 and
  // this function is never called synchronously at mount (only from a real
  // `playerPositionChanged` event below), so a first syllable at tick 0
  // only activates once such an event genuinely fires. The synchronous
  // initial paint below highlights the placeholder directly (its own
  // `at-highlight` toggle, independent of `activeIndex`), so it never leaks
  // into real syllable-highlight state.
  // Investigated for the "TIRO" measure 8->9 tie-boundary early-highlight
  // report (plan-99e6-2026-07-18-6d2b.md T001/T002,
  // feedback-lyrics-ticker-tiro-measure8-9310.md F001): this comparison
  // (last `flat[i]` with `tickPosition <= tickPosition`) is structurally
  // correct — no off-by-one, no stale `activeIndex` caching, no lookahead.
  // Confirmed two ways: (1) a synthetic tie-across-barline fixture in
  // `packages/shared/src/lyrics-walk.test.ts` already produces the
  // expected, non-early `tickPosition` for the post-tie syllable; (2)
  // replaying this exact scan against `walkSyllables`' real output for the
  // catalog's actual "TIRO" (Muse, Time Is Running Out) file across the
  // measure 8/9 tick range (26880-31200) returns the correct syllable at
  // every tick — the highlight only ever flips to "You're" at its own
  // tick 29760, never earlier. Neither this function nor `walkSyllables`
  // reproduces the reported early jump against current code/data, so the
  // root cause (if still present) is not a bug in this comparison or in
  // the shared walk's tie/dedup logic — see T003's task note for where
  // the investigation was left off.
  // Whether the strip holds on a break rather than a syllable: an empty bar
  // once singing has begun, or any position before the first syllable after
  // it has been sung (owner report 2026-11-29: a Stop, or a click-to-seek
  // into the intro, left the strip where it was). The placeholder is gone
  // for good by then (one-way), so it can't be what the strip anchors on;
  // the break's bar marker, or the boundary before the first word, is.
  // Before the first syllable is ever sung, the placeholder stays centered.
  function inBreak(): boolean {
    if (!sung) return false;
    return activeIndex < 0 || (currentMeasure >= 0 && !measureStartsSyllable[currentMeasure]);
  }
  function updateActiveSyllable(tickPosition: number): void {
    const index = lastIndexAtOrBefore(flat, (s) => s.tickPosition, tickPosition);
    updateCurrentMeasure(tickPosition);
    if (index !== activeIndex) {
      if (activeIndex < 0 && index >= 0) {
        placeholder.classList.remove('at-highlight');
        placeholder.style.display = 'none';
        sung = true;
      }
      if (activeIndex >= 0) spans[activeIndex].classList.remove('at-highlight');
      activeIndex = index;
      centeredEmptyMeasure = null;
      shownLine = activeIndex >= 0 ? lineOf[activeIndex] : 0;
      // A break is placed just below instead.
      if (!inBreak()) followHighlight(false);
    }
    if (inBreak() && centeredEmptyMeasure !== currentMeasure) {
      centeredEmptyMeasure = currentMeasure;
      centerEmptyMeasure(currentMeasure);
    }
    // Bar-line clearing (ui.md "Measure markers", user feedback
    // 2026-11-27): a syllable stays highlighted only within the bar it
    // starts in. At each bar line the highlight clears until that bar's
    // first syllable starts, whether or not the bar has any. No
    // per-syllable end times: it clears even if the syllable is still
    // sounding. The strip stays where it is, and the placeholder is
    // unaffected.
    const stale = currentMeasure >= 0 && activeIndex >= 0 && flat[activeIndex].tickPosition < measures[currentMeasure].tick;
    if (activeIndex >= 0) spans[activeIndex].classList.toggle('at-highlight', !stale);
  }

  // The measure containing the playback tick gets the current-bar style
  // (ui.md "Measure markers"). Measures are in playback order, so a
  // repeated measure's own marker for this pass is the one marked.
  function updateCurrentMeasure(tickPosition: number): void {
    const index = lastIndexAtOrBefore(measures, (m) => m.tick, tickPosition);
    if (index === currentMeasure) return;
    if (currentMeasure >= 0) markerEls[currentMeasure].classList.remove('lyrics-measure-marker--current');
    if (index >= 0) markerEls[index].classList.add('lyrics-measure-marker--current');
    currentMeasure = index;
  }

  // Synchronous initial paint (T005): centered and highlighted before any
  // playerPositionChanged event ever fires, not just reactively once one
  // does — this is what makes the very first render correct instead of
  // relying on a later event to fix it up.
  placeholder.classList.add('at-highlight');
  centerActiveSyllable();

  // Idle in glide mode: the band follows playback on its own. On leaving
  // glide mode the strip catches up from the player's current tick.
  let lastTick: number | null = null;
  const handler = (e: at.synth.PositionChangedEventArgs) => {
    lastTick = e.currentTick;
    if (scroll !== 'glide') updateActiveSyllable(e.currentTick);
  };
  applyGlide();
  api.playerPositionChanged.on(handler);

  // Recomputed on resize since the strip's/track's pixel geometry changes
  // (no alphaTab re-layout involved, see plan-lyrics-ticker-2026-07-03.md).
  // The bottom reserve (applyReserve, below) also depends on the viewport
  // height, which a ResizeObserver on the strip alone doesn't see. Line
  // mode's sizing lays out every line, so a drag-resize's burst of events
  // is coalesced to one run per frame.
  let resizeFrame = 0;
  const resizeHandler = () => {
    if (resizeFrame) return;
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = 0;
      // The height cap follows the viewport's height.
      sizeLineStrip();
      centerActiveSyllable();
      applyReserve();
    });
  };
  window.addEventListener('resize', resizeHandler);

  // Top position takes its own space (ui.md "Lyrics ticker position"):
  // the container — first in the tab view's flow (App.svelte) — is given
  // the strip's bottom edge (its height plus the hazard-strip clearance it
  // is pinned below) as its height, so the tab starts beneath it even at
  // the very top of the page, and alphaTab's own
  // `player.scrollOffsetY` shifts every auto-scroll down by the strip's
  // bottom edge, so the current bar's row lands beneath it rather than
  // behind it. alphaTab's scroll handlers read the setting at scroll time,
  // so no updateSettings() (and no re-render) is needed. A ResizeObserver
  // keeps both in step with the strip's real height (font-size preference,
  // desktop breakpoint). Bottom stays an overlay: auto-scroll aligns the
  // current row to the top, so a bottom strip never covers it mid-song.
  // At the end of a song, though, the last rows need scroll room to clear
  // it: the tab view's padding-bottom (App.svelte, `.engine-containers`,
  // this container's parent) reads `--lyrics-strip-bottom-reserve`, set
  // here to the strip's real distance from the viewport's bottom edge
  // (its height plus the bar and gap it sits above), so the large font
  // steps (up to 7rem on desktop) no longer leave the last rows behind it.
  function applyReserve(): void {
    const visible = overlay.style.display !== 'none';
    const isTop = visible && overlay.classList.contains('lyrics-overlay--top');
    const rect = overlay.getBoundingClientRect();
    container.style.height = isTop ? `${Math.ceil(rect.bottom)}px` : '';
    if (api.settings) api.settings.player.scrollOffsetY = isTop ? -Math.ceil(rect.bottom) : 0;
    const reserveHost = container.parentElement;
    if (visible && !isTop) {
      reserveHost?.style.setProperty('--lyrics-strip-bottom-reserve', `${Math.ceil(document.documentElement.clientHeight - rect.top)}px`);
    } else {
      reserveHost?.style.removeProperty('--lyrics-strip-bottom-reserve');
    }
  }
  // One observer for both, so the order is explicit: a width change first
  // re-sizes line mode's strip, then the reserve follows the strip's height.
  const stripObserver = new ResizeObserver(() => {
    const width = overlay.getBoundingClientRect().width;
    if (width !== sizedWidth) sizeLineStrip();
    applyReserve();
  });
  stripObserver.observe(overlay);
  applyReserve();

  // Each preference this strip follows (Settings › Lyrics), applied live.
  const unsubscribers = [
    onChange(lyricsVisible, (visible) => {
      overlay.style.display = visible ? '' : 'none';
      sizeLineStrip();
      applyReserve();
    }),
    onChange(lyricsTickerFontSize, (size) => {
      overlay.dataset.lyricsSize = size;
      sizeLineStrip();
    }),
    onChange(lyricsTickerPosition, (position) => {
      overlay.classList.toggle('lyrics-overlay--top', position === 'top');
      // The strip's pixel geometry moved — recenter against the new rect.
      centerActiveSyllable();
      applyReserve();
    }),
    onChange(lyricsTickerAnchor, (value) => {
      anchor = value;
      applyModeClasses();
      centerActiveSyllable();
    }),
    onChange(lyricsTickerScroll, (value) => {
      scroll = value;
      applyModeClasses();
      applyGlide();
      if (scroll !== 'glide' && lastTick !== null) updateActiveSyllable(lastTick);
      applyVisibility();
      sizeLineStrip();
      centerActiveSyllable();
    }),
    onChange(measureMarkersPreference, (markers) => {
      measureMarkers = markers;
      applyVisibility();
      sizeLineStrip();
      // Markers change the track's widths, and an empty bar centers on its
      // marker only while markers are shown.
      centerActiveSyllable();
    }),
  ];

  return {
    destroy() {
      destroyed = true;
      for (const unsubscribe of unsubscribers) unsubscribe();
      glideBand?.destroy();
      api.playerPositionChanged.off(handler);
      window.removeEventListener('resize', resizeHandler);
      cancelAnimationFrame(resizeFrame);
      stripObserver.disconnect();
      container.style.height = '';
      container.parentElement?.style.removeProperty('--lyrics-strip-bottom-reserve');
      if (api.settings) api.settings.player.scrollOffsetY = 0;
      overlay.remove();
    },
  };
}
