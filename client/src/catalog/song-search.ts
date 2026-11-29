/**
 * Song catalog search (ui.md Song & part modal; feedback
 * song-catalog-picker-unwieldy-7c3e F003): a song matches when its title or
 * artist contains the query, ignoring case, accents, punctuation and
 * spacing, so "dont look" finds "Don't Look Down" and "cafe" finds "Café".
 * A query with nothing left after that (blank, or only punctuation)
 * matches every song.
 */
export interface SearchableSong {
  name: string;
  artist: string;
}

/** Lowercase, strip accents, then drop everything but letters and digits. */
export function normalizeForSearch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

export function songMatches(song: SearchableSong, query: string): boolean {
  const q = normalizeForSearch(query);
  if (!q) return true;
  return normalizeForSearch(song.name).includes(q) || normalizeForSearch(song.artist).includes(q);
}

export function filterSongs<T extends SearchableSong>(songs: T[], query: string): T[] {
  return songs.filter((s) => songMatches(s, query));
}
