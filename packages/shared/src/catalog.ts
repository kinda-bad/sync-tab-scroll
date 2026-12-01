// Catalog types (datamodel.md Catalogue, CatalogSong, FlatSyncPoint): the
// filesystem-derived catalog the server scans and sends in `catalog` messages.

// --- Recording sync anchors (datamodel.md FlatSyncPoint) ---
// alphaTab's OWN named type, re-exported rather than redefined (constitution
// Principle V — check library idioms before building a custom mechanism — and
// Principle VI — named types over inline duplication). A bespoke shape was
// rejected: alphaTab already round-trips this exact structure via
// `Score.applyFlatSyncPoints()` / `exportFlatSyncPoints()`, and it is what
// alphatab.net's Media Sync Editor exports. `import type` keeps alphaTab out of
// this package's emitted JS — the re-export is type-only. The paired
// `flat-sync-point.type-test.ts` fails compilation if alphaTab's shape drifts.
import type { model } from '@coderline/alphatab';
export type FlatSyncPoint = model.FlatSyncPoint;

export interface CatalogPart {
  instrumentName: string;
  /** Index into the track list of CatalogSong.gpFilePath's parsed score — also the stable identifier Participant.selectedPart references for instrument parts (no separate id field; a track's index is already stable per song). */
  trackIndex: number;
  /**
   * Set in the song's `meta.json` on a part the band doesn't play (owner
   * request 2026-11-30), e.g. an original guitar part a band member's own
   * part replaces. The Song & part picker lists it in a collapsed section at
   * the bottom, Settings › Audio lists it last, and its synth track starts
   * muted for anyone who hasn't muted or unmuted it themselves. Absent means
   * played.
   */
  unused?: boolean;
}

export interface Catalogue {
  /** Stable catalogue slug (matches the catalogue directory name), or the literal `"default"` for songs with no catalogue directory. */
  id: string;
  /** Display name shown in the lobby's catalogue picker — always visible, even for a locked private catalogue (only its songs are withheld). */
  name: string;
  /** `false` only for a catalogue with a Catalogue Activation Key record (`catalogue.json`). A catalogue directory with no key record is public — presence of the key record *is* the privacy signal (datamodel.md Catalogue). */
  public: boolean;
}

/**
 * One extra GP lyric line of a song's lyrics track (datamodel.md
 * PassLyricRawLine, feature per-pass-lyrics). Guitar Pro's convention: on a
 * repeat, lyric line k (0-based) is sung on pass k. Dispatched like
 * `lyricsRawLine` (GP semantics), from its own start bar; on pass k of a bar
 * where it has syllables, they replace the song line's (`unrollSyllables`).
 */
export interface PassLyricRawLine {
  /** 0-based GP lyric line index, which is also the 0-based pass it is sung on. */
  line: number;
  /** The raw, un-dispatched line text, GP hyphen/`+` conventions intact. */
  rawLine: string;
  /** 0-based bar index its dispatch starts at (GPIF `<Offset>`). */
  startBar: number;
  /** Syllable count per display line (the line's own newlines), like `lyricLineBreaks`. */
  lineBreaks: number[];
}

export interface CatalogSong {
  /** Stable song slug, matches the catalog directory name. */
  id: string;
  /** `Catalogue.id` this song belongs to — `"default"` for a song with no catalogue directory (datamodel.md CatalogSong). */
  catalogueId: string;
  name: string;
  artist: string;
  /** Client-fetchable URL path to the source .gp file — one multi-track file per song. */
  gpFilePath: string;
  parts: CatalogPart[];
  /** Client-fetchable URL path to the raw .lrc synced-lyrics file. Null if no lyrics found either way. */
  lyricsLrc: string | null;
  /** Which track's beats carry the GP-embedded lyrics. Null when lyricsLrc came from the lrclib.net fallback. */
  lyricsTrackIndex: number | null;
  /** Which index into a beat's Beat.lyrics array to read. Same nullability as lyricsTrackIndex. */
  lyricsLineIndex: number | null;
  /** Syllable count per line, for regrouping the flat per-beat syllable stream. Same nullability as lyricsTrackIndex. */
  lyricLineBreaks: number[] | null;
  /** Raw, un-dispatched track-level GP lyric line (datamodel.md). When present, the overlay and pipeline re-dispatch it with GP semantics (`dispatchLyrics`, feedback F001) instead of trusting alphaTab's divergent per-beat `beat.lyrics`. Omitted when the song has no track-level line — fall back to `walkSyllables`. */
  lyricsRawLine?: string;
  /** The raw line's start-bar offset (GPIF `<Offset>`); omitted when 0. */
  lyricsRawLineStartBar?: number;
  /** The lyrics track's other non-empty GP lyric lines, sung on later passes of a repeat (feature per-pass-lyrics, datamodel.md). Omitted when the track has none. */
  lyricsPassLines?: PassLyricRawLine[];
  /**
   * Client-fetchable URL path to the song's operator-supplied `recording.mp3`
   * (same on-disk→URL rewrite as `gpFilePath`). Null when the song directory has
   * no usable recording. Its presence *together with* a non-null `syncPoints` is
   * what makes `Session.playbackSource: 'recording'` selectable for this song
   * (datamodel.md CatalogSong). Nullable and absent for a non-recording song, so
   * no existing consumer changes. `recordingTempoDivergence` from the superseded
   * plan is deliberately NOT added: with session-wide source every participant
   * hears identical audio, so notated tempo divergence cannot separate them and
   * the field would be dead weight (Principle II, datamodel.md).
   */
  recordingPath: string | null;
  /**
   * Tick↔recording-time anchors read verbatim from `meta.json` (pipeline.md),
   * applied to the loaded score via alphaTab's own `Score.applyFlatSyncPoints()`.
   * Null when absent. A song with `recordingPath` but no `syncPoints` is NOT
   * recording-capable — the loader logs and treats it as recording-less
   * (datamodel.md CatalogSong; T009).
   */
  syncPoints: FlatSyncPoint[] | null;
  /**
   * 1-based bar number a run-through starts at (per-song-default-start-point),
   * set by hand in `meta.json`. Selecting the song seeds the session's start
   * marker (`Session.startMarkerBar`) from it. Omitted when absent or invalid
   * (datamodel.md CatalogSong).
   */
  defaultStartBar?: number;
}

/**
 * A song is recording-capable — i.e. `Session.playbackSource: 'recording'` is
 * selectable for it — only when it has both an operator-supplied recording AND
 * the sync points that anchor it to the score (datamodel.md CatalogSong). Single
 * source of truth so the server (song-select reset, playback-source-set guard)
 * and client (T017 render condition) can't drift on the definition.
 */
export function isRecordingCapable(song: Pick<CatalogSong, 'recordingPath' | 'syncPoints'> | null | undefined): boolean {
  return !!song && song.recordingPath !== null && song.syncPoints !== null;
}

/**
 * Byte length of a catalogue's stored activation-key hash, `scrypt(key, salt,
 * CATALOGUE_KEY_HASH_BYTES)`. The pipeline writes hashes this long and the
 * server refuses any other length: a truncated hash is guessable.
 */
export const CATALOGUE_KEY_HASH_BYTES = 64;
