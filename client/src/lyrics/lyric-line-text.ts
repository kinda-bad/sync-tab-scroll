import type { CatalogSong } from '@sync-tab-scroll/shared';
import type { BandItem } from './horizontal-lyrics-band';

/**
 * Turns a raw GP lyric line into readable text (ui.md "Lyrics part
 * selected"): GP's dispatch markup is for placing syllables on beats, not
 * for reading. A `+` is a hold (standalone) or joins two words onto one beat
 * (`I+need`); alphaTab's chunker reads it as a space, and so does this. A `-`
 * splits a word into syllables (`se-cre-t`) and is joined back. The cost: a
 * hyphen the author meant literally is joined too.
 */
export function cleanRawLyricLine(text: string): string {
  return text.replace(/\+/g, ' ').replace(/-/g, '').replace(/\s+/g, ' ').trim();
}

/**
 * A tab syllable as shown: without the `-` that marks it as continuing into
 * the next syllable of the same word (`se-` `cret` reads `se` `cret`), so a
 * split word reads whole once its syllables sit together (owner request
 * 2026-11-30). Only that trailing `-` goes: a hyphen inside the syllable
 * stays, and a syllable that is nothing but hyphens (a standalone `-`) is
 * shown as it is rather than as nothing. Only for the tab's own syllables;
 * lrclib text keeps its hyphens.
 */
export function syllableDisplayText(text: string): string {
  const shown = text.replace(/-+$/, '');
  return shown === '' ? text : shown;
}

/**
 * A tab syllable as an item of the horizontal lyrics band
 * (horizontal-lyrics-band.ts): its shown text at its own tick. Not for
 * lrclib lines, which are placed by ms and keep their text.
 */
export function syllableBandItem(syllable: { text: string; tickPosition: number }): BandItem {
  return { text: syllableDisplayText(syllable.text), at: syllable.tickPosition };
}

/**
 * Whether this song's `.lrc` line text is the raw GP lyric line. The
 * pipeline (extract-lyrics) uses the GP line's own text when the raw lyrics
 * have more than one line; otherwise a tab-sourced song's line text comes
 * from lrclib, and an lrclib-sourced song's always does. lrclib text is
 * already plain, and may carry real hyphens.
 */
function lrcTextIsRawLyricLine(song: Pick<CatalogSong, 'lyricsTrackIndex' | 'lyricsRawLine'>): boolean {
  if (song.lyricsTrackIndex === null || !song.lyricsRawLine) return false;
  return song.lyricsRawLine.split('\n').filter((line) => line.trim().length > 0).length > 1;
}

/** The lyric sheet's text for one `.lrc` line: cleaned of GP markup when it is the raw GP line, as written otherwise. */
export function lyricLineDisplayText(song: Pick<CatalogSong, 'lyricsTrackIndex' | 'lyricsRawLine'>, text: string): string {
  return lrcTextIsRawLyricLine(song) ? cleanRawLyricLine(text) : text;
}
