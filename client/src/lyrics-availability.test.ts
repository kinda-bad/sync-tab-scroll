import { describe, expect, it } from 'vitest';
import type { CatalogSong } from '@sync-tab-scroll/shared';
import { lyricsTickerAvailability, lyricsTickerSettingsUsable } from './lyrics-availability';

const song = (over: Partial<CatalogSong> = {}): CatalogSong => ({
  id: 'creep',
  catalogueId: 'default',
  name: 'Creep',
  artist: 'Radiohead',
  gpFilePath: '/fixture.gp',
  parts: [{ instrumentName: 'Guitar', trackIndex: 0 }],
  lyricsLrc: '/fixture.lrc',
  lyricsTrackIndex: 0,
  lyricsLineIndex: 0,
  lyricLineBreaks: [],
  recordingPath: null,
  syncPoints: null,
  ...over,
});

describe('lyricsTickerAvailability (Settings › Lyrics, Show lyrics)', () => {
  it('is available on an instrument part of a song with a lyrics track', () => {
    expect(lyricsTickerAvailability(0, song())).toEqual({ available: true, reason: null });
  });

  it('explains a missing part first', () => {
    expect(lyricsTickerAvailability(null, song())).toEqual({ available: false, reason: 'Pick a part first.' });
  });

  it('explains the Lyrics part shows the full sheet instead', () => {
    expect(lyricsTickerAvailability('lyrics', song()).reason).toBe('The Lyrics part shows the full lyric sheet instead.');
  });

  it('points a song with only a line-timed .lrc at the Lyrics part', () => {
    expect(lyricsTickerAvailability(0, song({ lyricsTrackIndex: null })).reason).toBe('This song has no in-tab lyrics. Pick the Lyrics part to read them.');
  });

  it('says a song without lyrics has none', () => {
    expect(lyricsTickerAvailability(0, song({ lyricsTrackIndex: null, lyricsLrc: null })).reason).toBe('This song has no lyrics.');
  });
});

describe('lyricsTickerSettingsUsable (Settings › Lyrics, the ticker settings)', () => {
  it('follows availability once a part is picked', () => {
    expect(lyricsTickerSettingsUsable(0, song())).toBe(true);
    expect(lyricsTickerSettingsUsable('lyrics', song())).toBe(false);
    expect(lyricsTickerSettingsUsable(0, song({ lyricsTrackIndex: null }))).toBe(false);
  });

  it('stays usable before a song or part is picked, so it can be set ahead of time', () => {
    expect(lyricsTickerSettingsUsable(null, undefined)).toBe(true);
    expect(lyricsTickerSettingsUsable(null, song())).toBe(true);
  });

  it('is unusable before a part is picked when the song has no in-tab lyrics', () => {
    expect(lyricsTickerSettingsUsable(null, song({ lyricsTrackIndex: null }))).toBe(false);
  });
});
