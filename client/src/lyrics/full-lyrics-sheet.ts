import type { AlphaTabApi } from '@coderline/alphatab';
import type * as at from '@coderline/alphatab';
import type { CatalogSong } from '@sync-tab-scroll/shared';
import { lastIndexAtOrBefore } from './last-index-at-or-before';
import { parseLrc, type LrcLine } from './lrc-parser';
import { findLyricGaps, type LyricGap } from './lyrics-gap-timing';
import { lrcToTabTime } from './lrc-time-base';
import { lyricLineDisplayText } from './lyric-line-text';

/** One rendered gap indicator: its count-in dots on the upcoming line, and the drain bar above it. */
interface GapIndicatorHandle {
  gap: LyricGap;
  lineEl: HTMLElement;
  dotEls: HTMLElement[];
  drainEl: HTMLElement;
}

/**
 * The Lyrics part's full lyric sheet (ui.md Playback View): every `.lrc`
 * line stacked in `sheetEl`, the current one marked `.active` and scrolled
 * into view, with a gap timing indicator ahead of each instrumental gap.
 * Driven by the headless engine's own `playerPositionChanged`. Returns the
 * disposer, which the engine runs on teardown (constitution Principle X).
 */
export function createFullLyricsSheet(api: AlphaTabApi, song: CatalogSong & { lyricsLrc: string }, sheetEl: HTMLElement): () => void {
  let disposed = false;
  let lrcLines: LrcLine[] = []; // rendered (real-line-only) list — DOM building + active-line matching.
  let lineEls: HTMLElement[] = [];
  let activeLineIndex = -1;
  let gapScore: at.model.Score | undefined; // Set once the headless instance's scoreLoaded fires (may race the .lrc fetch below).
  let pendingAllLines: LrcLine[] | undefined; // The full (blank-gap-marker-included) parsed list, set once the .lrc fetch resolves — times as written in the .lrc.
  let gaps: LyricGap[] = [];
  let gapIndicators: GapIndicatorHandle[] = [];

  // Matches this codebase's existing prefers-reduced-motion convention
  // (client/src/styles/motifs.css) of gating smooth/animated effects
  // behind the media query rather than always animating.
  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Sets which line is marked active, moving the `.active` class rather
  // than re-rendering all lines, and scrolls the newly-active line into
  // view. Called from each playerPositionChanged tick below — same "one
  // function, two call sites" shape as lyrics-overlay.ts's
  // updateActiveSyllable/centerActiveSyllable split.
  function setActiveLine(index: number): void {
    if (index === activeLineIndex) return;
    if (activeLineIndex >= 0) lineEls[activeLineIndex].classList.remove('active');
    if (index >= 0) {
      const el = lineEls[index];
      el.classList.add('active');
      el.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
    }
    activeLineIndex = index;
  }

  // Gap detection (ui.md "Gap timing indicator") needs both the .lrc's
  // full parsed line list (fetched below) and the headless instance's own
  // loaded score (lyrics-gap-timing.ts's computeGapTiming reads the
  // score's masterBars/tempo data) — these resolve independently and in
  // no guaranteed order, so this is called from both completion points
  // and only actually computes once both are available.
  // Also where the .lrc's times move to tab time (infrastructure.md Lyrics
  // time base): an lrclib .lrc is recording time, converted through the
  // song's sync points, which needs the score. Both the active-line match
  // and the gap indicators read the converted list, never the raw one.
  function tryComputeGaps(): void {
    if (!gapScore || !pendingAllLines) return;
    const toTabTime = lrcToTabTime(song, gapScore);
    const timedLines = pendingAllLines.map((line) => ({ ...line, timeMs: toTabTime(line.timeMs) }));
    lrcLines = timedLines.filter((l) => l.text.length > 0);
    gaps = findLyricGaps(gapScore, timedLines);
    renderGapIndicators();
  }

  // T002 (feedback F006): the 4 count-in dots render as an inline prefix
  // on the upcoming line's own `.lyric-line` text (e.g. "···· Hello
  // there") rather than as a separate element positioned above it —
  // inserted as the line's leading children, ahead of its existing text
  // node, so removing them later (updateGapIndicators) leaves the
  // original text intact. The drain bar stays a separate element,
  // positioned directly above the upcoming line via insertBefore against
  // the *rendered* line list's own DOM nodes (lineEls) — insertBeforeIndex
  // === lineEls.length never occurs since this feature only covers a
  // leading gap or a gap between two real lines (plan: a trailing gap
  // after the last line is out of scope), so a reference node always
  // exists. brand.md: the drain bar carries every theme's class
  // unconditionally (`.gap-drain-tape`/`.gap-drain-led`/`.gap-drain-plain`) — CSS
  // decides which one actually renders per data-theme, same convention as
  // HazardBar's own `.hazard-stripes`/`.led-marquee` pair.
  function renderGapIndicators(): void {
    for (const handle of gapIndicators) {
      handle.dotEls.forEach((dot) => dot.remove());
      handle.drainEl.remove();
    }
    gapIndicators = gaps.map((gap) => {
      const lineEl = lineEls[gap.insertBeforeIndex];

      const dotFrag = document.createDocumentFragment();
      const dotEls = Array.from({ length: 4 }, () => {
        const dot = document.createElement('span');
        dot.className = 'gap-dot';
        dotFrag.appendChild(dot);
        return dot;
      });
      lineEl.insertBefore(dotFrag, lineEl.firstChild);

      const drainEl = document.createElement('div');
      drainEl.className = 'gap-drain gap-drain-tape gap-drain-led gap-drain-plain';
      drainEl.style.setProperty('--gap-fill', '1');
      sheetEl.insertBefore(drainEl, lineEl);

      return { gap, lineEl, dotEls, drainEl };
    });
  }

  // Lights each gap's dots in turn as its beat timestamps are reached, and
  // continuously shrinks its drain bar's --gap-fill from 1 (gap start) to
  // 0 (gap end) — same custom-property mechanism as HazardBar's
  // --hazard-fill, on this separate element (brand.md: not another
  // instance of that fill device).
  // T001 (feedback F003/F004): a gap's indicator (drain bar + dots) is
  // frozen in place forever once its gap fully elapses unless removed
  // here — the DOM node otherwise just sits there, fully drained/dotted,
  // for the rest of the song. Removed from both the DOM and the tracked
  // `gapIndicators` array (not just hidden) once `currentTimeMs` passes
  // `gap.endMs`, mirroring `renderGapIndicators`'s own removal shape.
  function updateGapIndicators(currentTimeMs: number): void {
    gapIndicators = gapIndicators.filter(({ gap, dotEls, drainEl }) => {
      if (currentTimeMs > gap.endMs) {
        dotEls.forEach((dot) => dot.remove());
        drainEl.remove();
        return false;
      }
      return true;
    });

    for (const { gap, dotEls, drainEl } of gapIndicators) {
      const totalMs = gap.endMs - gap.startMs;
      const fill = totalMs > 0 ? Math.max(0, Math.min(1, (gap.endMs - currentTimeMs) / totalMs)) : 0;
      drainEl.style.setProperty('--gap-fill', String(fill));

      const activeDot = lastIndexAtOrBefore(gap.timing.beatTimestampsMs, (ms) => ms, currentTimeMs);
      dotEls.forEach((dot, i) => dot.classList.toggle('active', i === activeDot));
    }
  }

  fetch(song.lyricsLrc)
    .then((res) => res.text())
    .then((content) => {
      if (disposed) return;
      const allLines = parseLrc(content);
      lrcLines = allLines.filter((l) => l.text.length > 0);
      sheetEl.textContent = '';
      lineEls = lrcLines.map((line) => {
        const el = document.createElement('div');
        el.className = 'lyric-line';
        el.textContent = lyricLineDisplayText(song, line.text);
        sheetEl.appendChild(el);
        return el;
      });
      // T003 (feedback F005): no line is marked active synchronously on
      // load — a prior "upcoming" pre-highlight of line 0 here read as
      // wrong for songs with a leading instrumental gap, since it claimed
      // a line was active before any real playback position confirmed
      // its timestamp had been reached. The sheet is still populated
      // immediately (never blank during an instrumental intro), just
      // with no line highlighted until a genuine playerPositionChanged
      // event below clears one.
      pendingAllLines = allLines;
      tryComputeGaps();
    });

  const onScoreLoaded = (score: at.model.Score) => {
    gapScore = score;
    tryComputeGaps();
  };

  const onPosition = (e: at.synth.PositionChangedEventArgs) => {
    if (lineEls.length === 0) return;
    // T003 (feedback F005): alphaTab fires an internal playerPositionChanged
    // during setup, well before real playback, with currentTime near/at 0
    // (same pattern as the isSeek internal-event guard in
    // session-sync-binding.ts) — that's not a "genuine" position update
    // confirming a line's timestamp has been reached, so it's ignored here.
    if (!api.isReadyForPlayback) return;
    // T003 (feedback F005): no active line (-1) until a real
    // playerPositionChanged event confirms a line's timestamp has been
    // reached. (A first line whose own timestamp is 0 still activates
    // immediately once that genuine event arrives, e.g. `currentTime: 0`.)
    setActiveLine(lastIndexAtOrBefore(lrcLines, (line) => line.timeMs, e.currentTime));
    updateGapIndicators(e.currentTime);
  };

  api.scoreLoaded.on(onScoreLoaded);
  api.playerPositionChanged.on(onPosition);

  return () => {
    disposed = true;
    api.scoreLoaded.off(onScoreLoaded);
    api.playerPositionChanged.off(onPosition);
  };
}
