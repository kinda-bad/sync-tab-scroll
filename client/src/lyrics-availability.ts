import type { CatalogSong, SelectedPart } from '@sync-tab-scroll/shared';

/** Whether this participant can show the in-tab lyrics ticker, and why not when they can't. */
export interface LyricsTickerAvailability {
  available: boolean;
  /** One sentence for the disabled Show lyrics setting's hint; null when available. */
  reason: string | null;
}

/**
 * The in-tab lyrics ticker needs an instrument part AND lyrics that came
 * from the song's GP file (`lyricsTrackIndex`): the Lyrics part shows the
 * full sheet instead, and a song without a lyrics track has nothing to tick
 * (T004, feedback F006). A song with only a line-timed .lrc still offers the
 * Lyrics part, so its reason points there (feedback-song-part-control-
 * during-playb-dba8 F004). Moved out of App.svelte when the toggle moved
 * from the Bar into Settings › Lyrics (menu-consolidation).
 */
export function lyricsTickerAvailability(selectedPart: SelectedPart | undefined, song: CatalogSong | undefined): LyricsTickerAvailability {
  if (selectedPart == null) return { available: false, reason: 'Pick a part first.' };
  if (selectedPart === 'lyrics') return { available: false, reason: 'The Lyrics part shows the full lyric sheet instead.' };
  if (song?.lyricsTrackIndex == null) {
    return {
      available: false,
      reason: song?.lyricsLrc ? 'This song has no in-tab lyrics. Pick the Lyrics part to read them.' : 'This song has no lyrics.',
    };
  }
  return { available: true, reason: null };
}
