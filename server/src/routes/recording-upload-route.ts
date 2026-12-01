import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { resolveUnder } from '@sync-tab-scroll/pipeline';
import { isValidSlug } from '@sync-tab-scroll/shared';
import { rescanAndBroadcastCatalog } from '../song-catalog/authoring-rescan.js';
import { isSongDir } from '../song-catalog/catalog-loader.js';
import { checkMp3, mp3HeadBytes } from '../song-catalog/mp3-check.js';
import type { HandlerContext } from '../context.js';
import { fail, json, requireOwner } from './http-util.js';
import { stageUpload } from './stage-upload.js';

const UPLOAD_ROUTE = /^\/catalogues\/([^/]+)\/songs\/([^/]+)\/recording$/;
const LIST_ROUTE = /^\/catalogues\/([^/]+)\/recordings$/;

/** The largest current recording is about 14 MB; this leaves room without inviting abuse. */
const DEFAULT_MAX_RECORDING_BYTES = 40 * 1024 * 1024; // 40 MiB

/** Staging lives inside the catalog root so the final rename never crosses filesystems (EXDEV on Railway's `/data` volume). The loader and `/catalog/` skip dot directories. */
const STAGING_DIR = '.recording-uploads';

const FIX_VBR = 'ffmpeg -i in.mp3 -map 0:a -c:a libmp3lame -b:a 320k -write_xing 1 recording.mp3';

export interface RecordingUploadRouteOptions {
  /** Its account store backs the owner gate; its catalog store is rescanned after an upload. */
  ctx: HandlerContext;
  /** The live catalog root. */
  catalogRoot: string;
  maxRecordingBytes?: number;
  /** Default true (config.ts `recordingUploadEnabled`). `false` answers 503 before any other check. */
  recordingUploadEnabled?: boolean;
}

/** The song folder `<catalogRoot>/<catalogueId>/<songId>/`, or null when either id is invalid or the folder has no `meta.json`. */
async function resolveSongDir(catalogRoot: string, catalogueId: string, songId: string): Promise<string | null> {
  if (!isValidSlug(catalogueId) || !isValidSlug(songId)) return null;
  let dir: string;
  try {
    dir = resolveUnder(catalogRoot, catalogueId, songId);
  } catch {
    return null;
  }
  return (await isSongDir(dir)) ? dir : null;
}

async function readMeta(songDir: string): Promise<{ name?: unknown; artist?: unknown; syncPoints?: unknown }> {
  try {
    return JSON.parse(await fs.promises.readFile(path.join(songDir, 'meta.json'), 'utf8'));
  } catch {
    return {};
  }
}

export interface RecordingStatus {
  id: string;
  name: string;
  artist: string;
  hasRecording: boolean;
  hasSyncPoints: boolean;
}

/** Every song folder in the catalogue, read from disk rather than the catalog store, which treats a recording without sync points as no recording. Null when the catalogue doesn't exist. */
async function listRecordings(catalogRoot: string, catalogueId: string): Promise<RecordingStatus[] | null> {
  if (!isValidSlug(catalogueId)) return null;
  let catalogueDir: string;
  let entries: fs.Dirent[];
  try {
    catalogueDir = resolveUnder(catalogRoot, catalogueId);
    entries = await fs.promises.readdir(catalogueDir, { withFileTypes: true });
  } catch {
    return null;
  }
  const songs: RecordingStatus[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    const songDir = path.join(catalogueDir, entry.name);
    if (!(await isSongDir(songDir))) continue;
    const meta = await readMeta(songDir);
    const hasRecording = await fs.promises.stat(path.join(songDir, 'recording.mp3')).then(
      (s) => s.isFile(),
      () => false,
    );
    songs.push({
      id: entry.name,
      name: typeof meta.name === 'string' ? meta.name : entry.name,
      artist: typeof meta.artist === 'string' ? meta.artist : '',
      hasRecording,
      hasSyncPoints: hasSyncPoints(meta),
    });
  }
  return songs.sort((a, b) => a.artist.localeCompare(b.artist) || a.name.localeCompare(b.name));
}

function hasSyncPoints(meta: { syncPoints?: unknown }): boolean {
  return Array.isArray(meta.syncPoints) && meta.syncPoints.length > 0;
}

/** Reads as much of the start of `file` as `checkMp3` needs. */
async function readHead(file: string): Promise<Uint8Array> {
  const handle = await fs.promises.open(file, 'r');
  try {
    const first = Buffer.alloc(10);
    const { bytesRead: firstRead } = await handle.read(first, 0, 10, 0);
    const want = mp3HeadBytes(first.subarray(0, firstRead));
    const head = Buffer.alloc(want);
    const { bytesRead } = await handle.read(head, 0, want, 0);
    return head.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/**
 * Mounts `GET /catalogues/:catalogueId/recordings` (each song's recording
 * status, for the "My catalogues" Recordings panel) and `PUT /catalogues/:catalogueId/songs/:songId/recording`
 * (plan-recording-uploads; infrastructure.md In-App Authoring). Owner only.
 * The body is the raw MP3. It is staged inside the catalog root, checked to be
 * a constant-bitrate MP3, then renamed over the song's `recording.mp3` and the
 * catalog is rescanned. A replaced recording is not kept (user, 2026-11-30).
 */
export function createRecordingUploadRequestHandler(opts: RecordingUploadRouteOptions): (req: IncomingMessage, res: ServerResponse) => boolean {
  const { ctx, catalogRoot, maxRecordingBytes = DEFAULT_MAX_RECORDING_BYTES, recordingUploadEnabled = true } = opts;

  async function handleUpload(catalogueId: string, songId: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!recordingUploadEnabled) {
      json(res, 503, { error: 'recording upload is not available' });
      req.resume();
      return;
    }
    if (!(await requireOwner(ctx.accountStore, req, res, catalogueId))) return;

    // After the owner gate, so a non-owner can't probe which songs exist.
    const songDir = await resolveSongDir(catalogRoot, catalogueId, songId);
    if (!songDir) {
      json(res, 404, { error: 'song not found' });
      req.resume();
      return;
    }

    const stagingDir = path.join(catalogRoot, STAGING_DIR);
    await fs.promises.mkdir(stagingDir, { recursive: true });
    const staged = path.join(stagingDir, crypto.randomUUID());
    // The staged file is removed before replying, so a client that sees the
    // answer never sees leftover staging.
    let reply: { status: number; body: unknown };
    try {
      reply = await placeRecording(req, staged, songDir);
    } finally {
      await fs.promises.rm(staged, { force: true });
    }
    json(res, reply.status, reply.body);
  }

  async function handleList(catalogueId: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!recordingUploadEnabled) {
      json(res, 503, { error: 'recording upload is not available' });
      return;
    }
    if (!(await requireOwner(ctx.accountStore, req, res, catalogueId))) return;
    const songs = await listRecordings(catalogRoot, catalogueId);
    if (!songs) {
      json(res, 404, { error: 'catalogue not found' });
      return;
    }
    json(res, 200, { songs });
  }

  async function placeRecording(req: IncomingMessage, staged: string, songDir: string): Promise<{ status: number; body: unknown }> {
    const result = await stageUpload(req, staged, maxRecordingBytes);
    if (!result.ok) {
      return result.reason === 'too-large' ? { status: 413, body: { error: 'recording too large' } } : { status: 400, body: { error: 'upload stream error' } };
    }

    const check = checkMp3(await readHead(staged));
    if (!check.ok) {
      const error =
        check.reason === 'not-mp3'
          ? 'not an MP3 file'
          : `the recording must be constant bitrate, or it drifts from the tab. Re-encode it with: ${FIX_VBR}`;
      return { status: 400, body: { error } };
    }

    await fs.promises.rename(staged, path.join(songDir, 'recording.mp3'));
    await rescanAndBroadcastCatalog(ctx);
    return { status: 200, body: { ok: true, hasSyncPoints: hasSyncPoints(await readMeta(songDir)) } };
  }

  return (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const listing = req.method === 'GET' && url.pathname.match(LIST_ROUTE);
    if (listing) {
      let catalogueId: string;
      try {
        catalogueId = decodeURIComponent(listing[1]!);
      } catch {
        json(res, 404, { error: 'catalogue not found' });
        return true;
      }
      handleList(catalogueId, req, res).catch((err) => fail(res, err, 'recording-list'));
      return true;
    }
    const upload = req.method === 'PUT' && url.pathname.match(UPLOAD_ROUTE);
    if (!upload) return false;
    let catalogueId: string;
    let songId: string;
    try {
      catalogueId = decodeURIComponent(upload[1]!);
      songId = decodeURIComponent(upload[2]!);
    } catch {
      json(res, 404, { error: 'song not found' });
      req.resume();
      return true;
    }
    handleUpload(catalogueId, songId, req, res).catch((err) => fail(res, err, 'recording-upload'));
    return true;
  };
}
