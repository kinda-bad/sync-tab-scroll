import type { AlphaTabApi } from '@coderline/alphatab';
import type * as at from '@coderline/alphatab';
import { playbackOrderOf, unrollSyllables, type CatalogSong, type PassLyricLine, type PlacedSyllable, type PlaybackOrder } from '@sync-tab-scroll/shared';
import { walkLyricBeats, walkLyricBeatsFromRawLine, groupIntoLines, groupPlacedIntoLines } from './lyrics-beat-walk';
import { createLyricsOverlay, type LyricsOverlay } from './lyrics-overlay';
import { createHorizontalLyricsBand } from './horizontal-lyrics-band';
import { createFullLyricsSheet } from './full-lyrics-sheet';
import { parseLrc, type LrcLine } from './lrc-parser';
import { playbackMeasureBoundaries } from './lyrics-gap-timing';
import { lrcToTabTime } from './lrc-time-base';
import { lyricLineDisplayText, syllableDisplayText } from './lyric-line-text';

export interface EngineLyricsContainers {
  /** Where the in-tab ticker (or the horizontal view's in-tab band) goes, above the tab. */
  overlayContainer: HTMLElement;
  /** The Lyrics part's own lyrics: the full sheet, or its horizontal band. */
  fullLyricsEl: HTMLElement;
}

/**
 * Mounts whichever lyrics display this engine shows (ui.md Playback View),
 * and returns the disposer that tears it down with the engine (constitution
 * Principle X). Each display follows its own preferences (preferences.ts).
 *
 * - An instrument part, a song with in-tab lyrics: the ticker over the
 *   tab, or in the horizontal view the lyrics band above it.
 * - The Lyrics part in the horizontal view: the band alone, from the GP
 *   lyric track when the song has one, else from the `.lrc` lines.
 * - The Lyrics part otherwise: the full lyric sheet from the `.lrc`.
 */
export function mountEngineLyrics(
  api: AlphaTabApi,
  song: CatalogSong,
  containers: EngineLyricsContainers,
  { isLyricsPart, horizontal }: { isLyricsPart: boolean; horizontal: boolean },
): () => void {
  let overlay: LyricsOverlay | undefined;
  let disposeSheet: (() => void) | undefined;
  let disposed = false;
  const offs: (() => void)[] = [];

  const gpLyrics =
    song.lyricsTrackIndex !== null && song.lyricsLineIndex !== null && song.lyricLineBreaks
      ? { lyricsTrackIndex: song.lyricsTrackIndex, lyricsLineIndex: song.lyricsLineIndex, lyricLineBreaks: song.lyricLineBreaks }
      : null;

  // Built on midiLoad, not scoreLoaded: syllables and measure markers go on
  // the playback timeline (repeats expanded, infrastructure.md In-Tab Lyrics
  // Overlay), and alphaTab's playback order (`api.tickCache`) only exists
  // once the MIDI is generated. Once per engine: a later MIDI regeneration
  // plays the same score in the same order.
  const onMidiPlaced = (build: (placed: PlacedSyllable[], order: PlaybackOrder) => LyricsOverlay | undefined) => {
    if (!gpLyrics) return;
    const onMidiLoad = () => {
      const score = api.score;
      const tickCache = api.tickCache;
      if (overlay || !score || !tickCache) return;
      const { placed, order } = placeSongLyrics(song, score, tickCache, gpLyrics.lyricsTrackIndex, gpLyrics.lyricsLineIndex, gpLyrics.lyricLineBreaks);
      overlay = build(placed, order);
    };
    api.midiLoad.on(onMidiLoad);
    offs.push(() => api.midiLoad.off(onMidiLoad));
  };

  if (!isLyricsPart && gpLyrics) {
    onMidiPlaced((placed, order) => {
      const measures = playbackMeasureBoundaries(order.plays);
      // The horizontal view's lyrics band (above the tab) replaces the
      // single-line ticker, from the same placed syllable stream; the
      // ticker's scroll modes don't apply to it, its Show lyrics and font
      // size do. No syllables, no band: the tab keeps the whole height.
      if (horizontal && placed.length === 0) return undefined;
      // The song's own lines, one per pass (whole-line mode,
      // lyrics-ticker-scroll-modes); the other modes read them flat.
      return horizontal
        ? createHorizontalLyricsBand(
            api,
            placed.map((s) => ({ text: syllableDisplayText(s.text), at: s.tickPosition })),
            containers.overlayContainer,
            { unit: 'tick', measures, followTickerPreferences: true },
          )
        : createLyricsOverlay(api, groupPlacedIntoLines(placed, gpLyrics.lyricLineBreaks, passLineBreaksOf(song)), containers.overlayContainer, { measures });
    });
  } else if (isLyricsPart && horizontal) {
    // The Lyrics part in the horizontal view (feature horizontal-scroll-
    // view): the same side-scrolling band, alone and vertically centered,
    // in place of the stacked sheet. From the GP lyric track when the song
    // has one (the in-tab band's syllables, on the playback timeline), else
    // from the `.lrc` lines by time (converted to tab time, as the sheet
    // does). The sheet's gap indicators don't carry over.
    containers.fullLyricsEl.textContent = '';
    if (gpLyrics) {
      onMidiPlaced((placed, order) =>
        createHorizontalLyricsBand(
          api,
          placed.map((s) => ({ text: syllableDisplayText(s.text), at: s.tickPosition })),
          containers.fullLyricsEl,
          { unit: 'tick', measures: playbackMeasureBoundaries(order.plays) },
        ),
      );
    } else if (song.lyricsLrc) {
      let lrcScore: at.model.Score | undefined;
      let lrcAll: LrcLine[] | undefined;
      const build = () => {
        if (disposed || !lrcScore || !lrcAll || overlay) return;
        const toTabTime = lrcToTabTime(song, lrcScore);
        const lines = lrcAll.filter((l) => l.text.length > 0).map((l) => ({ text: lyricLineDisplayText(song, l.text), at: toTabTime(l.timeMs) }));
        overlay = createHorizontalLyricsBand(api, lines, containers.fullLyricsEl, { unit: 'ms' });
      };
      fetch(song.lyricsLrc)
        .then((res) => res.text())
        .then((content) => {
          lrcAll = parseLrc(content);
          build();
        });
      const onScoreLoaded = (score: at.model.Score) => {
        lrcScore = score;
        build();
      };
      api.scoreLoaded.on(onScoreLoaded);
      offs.push(() => api.scoreLoaded.off(onScoreLoaded));
    }
  } else if (isLyricsPart && song.lyricsLrc) {
    disposeSheet = createFullLyricsSheet(api, { ...song, lyricsLrc: song.lyricsLrc }, containers.fullLyricsEl);
  }

  return () => {
    disposed = true;
    for (const off of offs) off();
    // api.destroy() only tears down alphaTab's own DOM/synth — the ticker
    // is this module's DOM and would otherwise keep scrolling the OLD
    // song's lyrics under the new engine (observed live during the F001
    // fix verification).
    overlay?.destroy();
    disposeSheet?.();
  };
}

/**
 * The song's lyrics placed on the playback timeline, for the in-tab ticker and
 * both horizontal lyrics bands: GP-semantics dispatch from the published raw
 * line when present (feedback F001; per-beat walkSyllables stays the legacy
 * fallback), regrouped into the song's lines, then unrolled over alphaTab's
 * playback order (`api.tickCache`). The song's per-pass lyric lines
 * (`lyricsPassLines`, feature per-pass-lyrics) are dispatched the same way,
 * each from its own start bar, so a repeated bar's later pass shows its own
 * words — the same `unrollSyllables` call the pipeline's `.lrc` makes.
 */
function placeSongLyrics(
  song: CatalogSong,
  score: at.model.Score,
  tickCache: Parameters<typeof playbackOrderOf>[1],
  lyricsTrackIndex: number,
  lyricsLineIndex: number,
  lyricLineBreaks: number[],
): { placed: PlacedSyllable[]; order: PlaybackOrder } {
  const rawLine = song.lyricsRawLine;
  const syllables = rawLine
    ? walkLyricBeatsFromRawLine(score, lyricsTrackIndex, rawLine, song.lyricsRawLineStartBar ?? 0)
    : walkLyricBeats(score, lyricsTrackIndex, lyricsLineIndex);
  const written = groupIntoLines(syllables, lyricLineBreaks).flat();
  const passLines: PassLyricLine[] = rawLine
    ? (song.lyricsPassLines ?? []).map((pass) => ({
        line: pass.line,
        syllables: walkLyricBeatsFromRawLine(score, lyricsTrackIndex, pass.rawLine, pass.startBar),
      }))
    : [];
  const order = playbackOrderOf(score, tickCache);
  return { placed: unrollSyllables(written, order.masterBarStarts, order.plays, passLines), order };
}

/** Each per-pass lyric line's own display-line breaks, keyed by its GP line index (`groupPlacedIntoLines`). */
function passLineBreaksOf(song: CatalogSong): Map<number, number[]> {
  return new Map((song.lyricsPassLines ?? []).map((pass) => [pass.line, pass.lineBreaks]));
}
