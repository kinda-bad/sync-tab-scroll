import * as fs from 'node:fs';
import * as path from 'node:path';
import type { CatalogPart, CatalogSong, Catalogue, FlatSyncPoint, PassLyricRawLine } from '@sync-tab-scroll/shared';
import { parseCatalogueRecord, type CatalogueRecord } from '@sync-tab-scroll/pipeline';
import { hasConsent } from './consent.js';

export const DEFAULT_CATALOGUE_ID = 'default';

interface SongMeta {
  name: string;
  artist: string;
  parts: CatalogPart[];
  lyricsTrackIndex: number | null;
  lyricsLineIndex: number | null;
  lyricLineBreaks: number[] | null;
  lyricsRawLine?: string;
  lyricsRawLineStartBar?: number;
  /** Per-pass lyric lines (feature per-pass-lyrics), pipeline-derived; passed through as-is. */
  lyricsPassLines?: PassLyricRawLine[];
  /**
   * Tick↔recording-time anchors authored in alphatab.net's Media Sync Editor,
   * stored verbatim in `meta.json` (datamodel.md FlatSyncPoint, pipeline.md).
   * Absent for a non-recording song; required alongside a `recording.mp3` for the
   * song to be recording-capable (T009).
   */
  syncPoints?: FlatSyncPoint[];
  /** 1-based bar a run-through starts at (per-song-default-start-point); hand-set, validated by `readDefaultStartBar`. */
  defaultStartBar?: unknown;
}

/**
 * Validates `meta.json`'s hand-set `defaultStartBar`: a positive integer
 * passes through; anything else is logged (naming the song) and dropped, so a
 * typo costs only the start point, never the song (skip-not-fatal, same
 * posture as the rest of the loader). Whether the bar exists in the score is
 * checked on the client, which is the only side that parses the `.gp`.
 */
function readDefaultStartBar(meta: SongMeta, relPath: string): number | undefined {
  const value = meta.defaultStartBar;
  if (value === undefined) return undefined;
  if (typeof value === 'number' && Number.isInteger(value) && value >= 1) return value;
  console.warn(
    `[catalog-loader] song "${path.basename(relPath)}" has an invalid defaultStartBar (${JSON.stringify(value)}) in meta.json; ignoring it (expected a 1-based bar number)`,
  );
  return undefined;
}

/**
 * A catalogue as held in server memory: the client-safe `Catalogue`
 * (id/name/public) plus, for a private catalogue, the raw `salt`/`hash`
 * key material used to verify `catalogue-unlock` attempts server-side, and the
 * activation-key `epoch` (datamodel.md; §13 S5) a persisted `CatalogueMembership`
 * must match to still grant access. `salt`/`hash`/`epoch` are never sent to any
 * client — `visibleCatalog` (visible-catalog.ts) strips them before delivery.
 */
export interface LoadedCatalogue extends Catalogue {
  salt?: string;
  hash?: string;
  /** Activation-key epoch (private catalogues only); defaults to 1 when catalogue.json omits it. */
  epoch?: number;
}

/**
 * What `loadCatalog` returns: the server-global catalogue list plus every
 * loaded song, catalogue-tagged. Read-only: `CatalogStore` holds the one
 * current scan and replaces it whole on a rescan, so nothing edits it in place.
 */
export interface LoadedCatalog {
  readonly catalogues: readonly Readonly<LoadedCatalogue>[];
  readonly songs: readonly CatalogSong[];
}

/**
 * Reads a single song directory (identified by its path relative to
 * `catalogRoot`, e.g. `creep` or `premium-pack/creep`) into a
 * `CatalogSong`. `catalogueId` is the owning catalogue's id. The URL paths
 * published to clients mirror the on-disk relative layout, so a nested
 * catalogue's songs resolve under `/catalog/<catalogue-slug>/<song-slug>/`
 * (infrastructure.md Song Catalog Delivery).
 */
async function loadSong(catalogRoot: string, relPath: string, catalogueId: string): Promise<CatalogSong> {
  const songDir = path.join(catalogRoot, relPath);
  const meta: SongMeta = JSON.parse(await fs.promises.readFile(path.join(songDir, 'meta.json'), 'utf8'));

  // Ignore dotfiles when picking the tab source: a macOS AppleDouble sidecar
  // (`._<name>.gp`, an xattr blob left by a tar transfer that preserves
  // extended attributes) both ends in `.gp` and sorts ahead of the real
  // file, so a bare `.endsWith('.gp')` would select the unparseable blob.
  const gpFile = (await fs.promises.readdir(songDir)).find((f) => f.endsWith('.gp') && !f.startsWith('.'));
  if (!gpFile) throw new Error(`No .gp file found in catalog directory: ${songDir}`);

  const lrcPath = path.join(songDir, 'lyrics.lrc');
  const urlPrefix = `/catalog/${relPath}`;

  // Recording discovery (T008/T009). The recording is a fixed `recording.mp3`
  // filename — an exact-name lookup inherently excludes a `._recording.mp3`
  // AppleDouble sidecar. A recording is only usable if it is also anchored to
  // the score by `syncPoints`; without anchors it cannot be aligned to the tab
  // at all, so (T009) we treat it as recording-less and warn, naming the song —
  // the same skip-not-fatal posture the loader applies elsewhere.
  const syncPoints = meta.syncPoints ?? null;
  const hasRecording = await exists(path.join(songDir, 'recording.mp3'));
  let recordingPath: string | null = null;
  if (hasRecording) {
    if (syncPoints) {
      recordingPath = `${urlPrefix}/recording.mp3`;
    } else {
      // T009: an unanchored recording cannot be aligned to the score, so it is
      // treated as recording-less — logged (naming the song), not fatal.
      console.warn(
        `[catalog-loader] song "${path.basename(relPath)}" has a recording.mp3 but no syncPoints in meta.json; treating it as recording-less (an unanchored recording cannot be aligned to the score)`,
      );
    }
  }

  const defaultStartBar = readDefaultStartBar(meta, relPath);

  return {
    id: path.basename(relPath),
    catalogueId,
    name: meta.name,
    artist: meta.artist,
    gpFilePath: `${urlPrefix}/${gpFile}`,
    parts: meta.parts,
    lyricsLrc: (await exists(lrcPath)) ? `${urlPrefix}/lyrics.lrc` : null,
    lyricsTrackIndex: meta.lyricsTrackIndex,
    lyricsLineIndex: meta.lyricsLineIndex,
    lyricLineBreaks: meta.lyricLineBreaks,
    lyricsRawLine: meta.lyricsRawLine,
    lyricsRawLineStartBar: meta.lyricsRawLineStartBar,
    ...(Array.isArray(meta.lyricsPassLines) && meta.lyricsPassLines.length > 0 && { lyricsPassLines: meta.lyricsPassLines }),
    recordingPath,
    syncPoints,
    ...(defaultStartBar !== undefined && { defaultStartBar }),
  };
}

/** True when `p` exists. The async counterpart of `fs.existsSync`, so a rescan in the request path never blocks the event loop. */
async function exists(p: string): Promise<boolean> {
  try {
    await fs.promises.access(p);
    return true;
  } catch {
    return false;
  }
}

/** True when `dir` is itself a song directory (has a `meta.json`). */
export function isSongDir(dir: string): Promise<boolean> {
  return exists(path.join(dir, 'meta.json'));
}

/**
 * Loads one song's `CatalogSong`, applying the `requireSongConsent` gate
 * and swallowing/logging a malformed directory rather than throwing —
 * shared by the flat (`default`) and nested (catalogue) scan paths.
 * Returns `null` when the song is skipped.
 */
async function tryLoadSong(catalogRoot: string, relPath: string, catalogueId: string, requireSongConsent: boolean): Promise<CatalogSong | null> {
  const songDir = path.join(catalogRoot, relPath);
  if (requireSongConsent && !(await hasConsent(songDir))) {
    console.log(`[catalog-loader] skipping "${relPath}": no consent record (REQUIRE_SONG_CONSENT is enabled)`);
    return null;
  }
  try {
    return await loadSong(catalogRoot, relPath, catalogueId);
  } catch (err) {
    console.error(`[catalog-loader] skipping malformed catalog directory "${relPath}":`, err instanceof Error ? err.message : err);
    return null;
  }
}

/**
 * Scans `CATALOG_ROOT` (at startup and on each `CatalogStore.rescan()`) and builds the server-global
 * catalogue set: a list of `Catalogue`s and every song tagged with its
 * `catalogueId`. Two directory layouts are supported, distinguished by
 * marker files rather than names (datamodel.md, infrastructure.md Song
 * Catalog Delivery):
 *
 * - A top-level directory with a `meta.json` is a song in the implicit,
 *   always-public `"default"` catalogue — today's flat
 *   `catalog/<song-slug>/` layout, unchanged and needing no migration.
 * - A top-level directory with a `catalogue.json` is a *private* catalogue;
 *   the record's `salt`/`hash` gate its songs behind an activation key. A
 *   top-level directory with no `catalogue.json` of its own but containing
 *   song subdirectories is a *public* catalogue. Either way its songs live
 *   one level down, at `catalog/<catalogue-slug>/<song-slug>/`.
 *
 * The pipeline is the only writer of this structure (pipeline.md) — the
 * server only reads it. A malformed song directory (missing/invalid
 * meta.json, no .gp file) or catalogue record is logged and skipped rather
 * than thrown, so one bad entry can't take down startup.
 *
 * `requireSongConsent` (infrastructure.md Song Consent Gate, off by
 * default) additionally skips any song directory lacking a valid consent
 * record — logged, not silently dropped, same as any other skip above.
 */
export async function loadCatalog(catalogRoot: string, requireSongConsent = false): Promise<LoadedCatalog> {
  if (!(await exists(catalogRoot))) return { catalogues: [], songs: [] };

  // Dot directories are never catalogues or songs: the catalog sync keeps its
  // staging and backups in them (catalog-sync.ts).
  const entries = (await fs.promises.readdir(catalogRoot, { withFileTypes: true })).filter((e) => e.isDirectory() && !e.name.startsWith('.'));

  const catalogues: LoadedCatalogue[] = [];
  const songs: CatalogSong[] = [];
  let hasDefaultSong = false;

  for (const entry of entries) {
    const entryDir = path.join(catalogRoot, entry.name);

    // A flat song directory (today's layout) belongs to the implicit
    // "default" catalogue.
    if (await isSongDir(entryDir)) {
      const song = await tryLoadSong(catalogRoot, entry.name, DEFAULT_CATALOGUE_ID, requireSongConsent);
      if (song) {
        songs.push(song);
        hasDefaultSong = true;
      }
      continue;
    }

    const catalogueJsonPath = path.join(entryDir, 'catalogue.json');
    const isPrivate = await exists(catalogueJsonPath);

    // Otherwise this is a catalogue directory: private if it has a
    // catalogue.json, public if it merely holds song subdirectories.
    const songSubdirs = [];
    for (const e of await fs.promises.readdir(entryDir, { withFileTypes: true })) {
      if (e.isDirectory() && !e.name.startsWith('.') && (await isSongDir(path.join(entryDir, e.name)))) songSubdirs.push(e);
    }

    if (!isPrivate && songSubdirs.length === 0) {
      // Neither a song directory, a catalogue.json holder, nor a directory
      // of songs — not something this loader recognizes; skip it quietly.
      continue;
    }

    let catalogue: LoadedCatalogue;
    if (isPrivate) {
      let record: CatalogueRecord;
      try {
        record = parseCatalogueRecord(await fs.promises.readFile(catalogueJsonPath, 'utf8'));
      } catch (err) {
        // Fail closed: a record that doesn't parse, or has the wrong shape,
        // could never be unlocked, so its songs are not served at all.
        console.error(`[catalog-loader] skipping catalogue "${entry.name}": malformed catalogue.json:`, err instanceof Error ? err.message : err);
        continue;
      }
      catalogue = { id: entry.name, name: record.name, public: false, salt: record.salt, hash: record.hash, epoch: record.epoch ?? 1 };
    } else {
      catalogue = { id: entry.name, name: entry.name, public: true };
    }
    catalogues.push(catalogue);

    for (const sub of songSubdirs) {
      const song = await tryLoadSong(catalogRoot, path.join(entry.name, sub.name), catalogue.id, requireSongConsent);
      if (song) songs.push(song);
    }
  }

  if (hasDefaultSong) {
    catalogues.unshift({ id: DEFAULT_CATALOGUE_ID, name: DEFAULT_CATALOGUE_ID, public: true });
  }

  return { catalogues, songs };
}
