import { describe, expect, it } from 'vitest';
import { filterSongs, songMatches } from './song-search';

// Made-up titles and artists (catalog content stays out of tests).
const song = (name: string, artist: string) => ({ name, artist });

describe('song search (feedback song-catalog-picker-unwieldy-7c3e F003)', () => {
  it('matches a case-insensitive substring of the title', () => {
    expect(songMatches(song('Paper Lanterns', 'The Gray Owls'), 'lANTer')).toBe(true);
  });

  it('matches the artist too', () => {
    expect(songMatches(song('Paper Lanterns', 'The Gray Owls'), 'gray owl')).toBe(true);
  });

  it('rejects a song matching neither', () => {
    expect(songMatches(song('Paper Lanterns', 'The Gray Owls'), 'harbor')).toBe(false);
  });

  it('ignores accents on either side', () => {
    expect(songMatches(song('Café Señora', 'Zoë Brandt'), 'cafe senora')).toBe(true);
    expect(songMatches(song('Cafe Senora', 'Zoe Brandt'), 'zoë')).toBe(true);
  });

  it('ignores punctuation and spacing on either side', () => {
    expect(songMatches(song('Can I Come Home?', 'Night/Shift'), 'can i come home')).toBe(true);
    expect(songMatches(song("Don't Look Down", 'Night/Shift'), 'dont look')).toBe(true);
    expect(songMatches(song('Static', 'Night/Shift'), 'night shift')).toBe(true);
  });

  it('a blank or punctuation-only query matches everything', () => {
    expect(songMatches(song('Static', 'Night/Shift'), '')).toBe(true);
    expect(songMatches(song('Static', 'Night/Shift'), '  ?! ')).toBe(true);
  });

  it('filterSongs keeps order and drops non-matches', () => {
    const songs = [song('Alpha Road', 'A'), song('Beta Road', 'B'), song('Gamma Hill', 'C')];
    expect(filterSongs(songs, 'road').map((s) => s.name)).toEqual(['Alpha Road', 'Beta Road']);
  });
});
