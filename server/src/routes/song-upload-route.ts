import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extractLyrics, recordConsent, resolveUnder } from '@sync-tab-scroll/pipeline';
import { rescanAndBroadcastCatalog } from '../song-catalog/authoring-rescan.js';
import type { HandlerContext } from '../context.js';
import { fail, json, requireOwner } from './http-util.js';
import { isValidSlug } from '@sync-tab-scroll/shared';
import { validateField, validateSlug, validateSongTextField } from '../input-validation.js';

// T010: artist/title/submitterName field cap (implementation-time judgment,
// following input-validation.ts's precedent — plan's Open Questions). These
// feed buildStagedFilename's path construction below, so a reject-not-
// sanitize check runs before that ever happens.
const FIELD_MAX_LENGTH = 128;

const ROUTE = /^\/catalogues\/([^/]+)\/songs$/;

/** Hard ceiling on the raw upload body (infrastructure.md Upload trust surface, "a request body size limit") — a `.gp` file is a small zip; nothing legitimate needs to be this large. */
const DEFAULT_MAX_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MiB

/** Hard ceiling on the pipeline extraction stage (infrastructure.md, "a parse timeout ... must not be allowed to hang the request indefinitely"). */
const DEFAULT_PARSE_TIMEOUT_MS = 30_000;

export interface SongUploadRouteOptions {
  /** The shared server context: its account store backs the owner gate, and its catalog store is rescanned after an upload lands. */
  ctx: HandlerContext;
  /** The LIVE catalog root — staging never writes here until a validated result is moved in. */
  catalogRoot: string;
  maxUploadBytes?: number;
  parseTimeoutMs?: number;
  /** T014: gates this route's availability (default true — see config.ts's `songUploadEnabled`). `false` makes every request 503, before the auth/ownership checks even run. */
  songUploadEnabled?: boolean;
}

/** Removes a directory tree, swallowing errors — staging cleanup is best-effort; a leftover temp dir is disk-space debt, never a correctness issue (it's never linked into the live catalog). */
function cleanup(dir: string): void {
  fs.rm(dir, { recursive: true, force: true }, () => {});
}

/**
 * Drains `req` into a staged temp file, enforcing `maxUploadBytes` DURING the
 * stream — not just via a `Content-Length` header check, which a malicious or
 * buggy client can omit or lie about (infrastructure.md "a request body size
 * limit"). The moment the running byte count exceeds the limit, the request
 * socket is destroyed and the partial temp file is deleted: an oversized
 * upload is rejected before it is ever fully buffered or written anywhere
 * durable (T009's exact test requirement).
 */
function stageUpload(req: IncomingMessage, destPath: string, maxUploadBytes: number): Promise<{ ok: true } | { ok: false; reason: 'too-large' | 'stream-error' }> {
  return new Promise((resolve) => {
    let bytes = 0;
    let settled = false;
    const out = fs.createWriteStream(destPath);

    const fail = (reason: 'too-large' | 'stream-error') => {
      if (settled) return;
      settled = true;
      out.destroy();
      // Stop reading further body data and discard whatever arrives after
      // this point — but deliberately DON'T destroy the socket: the caller
      // still needs to send the 413/400 response on it. `resume()` drains
      // the remainder so the connection can be cleanly reused/closed once
      // the response is written, instead of hanging half-read.
      req.removeAllListeners('data');
      req.resume();
      fs.rm(destPath, { force: true }, () => {});
      resolve({ ok: false, reason });
    };

    req.on('data', (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > maxUploadBytes) {
        fail('too-large');
        return;
      }
      // Backpressure-unaware write is fine here: bodies are capped at
      // maxUploadBytes (a few tens of MB at most), never large enough for
      // buffered-write memory pressure to matter.
      out.write(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      out.end(() => resolve({ ok: true }));
    });
    req.on('error', () => fail('stream-error'));
    out.on('error', () => fail('stream-error'));
  });
}

/**
 * The upload's target catalogue directory, or `null` when `catalogueId`
 * isn't a valid catalogue slug (which also refuses the reserved, flat
 * `default`) or names no directory under `catalogRoot`.
 */
async function resolveCatalogueDir(catalogRoot: string, catalogueId: string): Promise<string | null> {
  if (!validateSlug(catalogueId).ok) return null;
  const dir = resolveUnder(catalogRoot, catalogueId);
  try {
    return (await fs.promises.stat(dir)).isDirectory() ? dir : null;
  } catch {
    return null;
  }
}

/** True when `dir/meta.json` exists, the loader's mark of a song directory. */
async function isSongDir(dir: string): Promise<boolean> {
  try {
    return (await fs.promises.stat(path.join(dir, 'meta.json'))).isFile();
  } catch {
    return false;
  }
}

/**
 * True when a song with id `songSlug` already exists outside `catalogueId`:
 * flat in the `default` catalogue or in any other catalogue directory. Song
 * ids are global (session `selectedSong`, `song-select` and the client look a
 * song up by id alone), so a second song with the same id would shadow the
 * first (F036). Checked on disk, not in the `CatalogStore`, which hides
 * consent-gated and malformed songs.
 */
async function songIdTakenElsewhere(catalogRoot: string, catalogueId: string, songSlug: string): Promise<boolean> {
  if (await isSongDir(path.join(catalogRoot, songSlug))) return true;
  const entries = await fs.promises.readdir(catalogRoot, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name === catalogueId) continue;
    if (await isSongDir(path.join(catalogRoot, entry.name, songSlug))) return true;
  }
  return false;
}

/** `<artist>-<title>-MM-DD-YYYY.gp`, the catalog's usual `.gp` filename (pipeline.md), built from the submitted metadata rather than an attacker-controlled original filename. The route passes artist and title to `extractLyrics` directly rather than having it parse them back, since a hyphenated artist can't round-trip through this shape (F038). */
function buildStagedFilename(artist: string, title: string): string {
  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const yyyy = String(now.getFullYear());
  return `${artist}-${title}-${mm}-${dd}-${yyyy}.gp`;
}

/**
 * Races a promise against a timeout, WITHOUT cancelling the underlying work
 * (`extractLyrics` accepts no `AbortSignal` — reusing it as-is per
 * infrastructure.md, not forking a cancellable copy). On timeout, resolves
 * `{ ok: false, reason: 'timeout' }` so the caller moves on immediately
 * (never hangs the HTTP response past the deadline); a late completion is
 * silently dropped (never resolves/rejects the returned promise a second
 * time), so a slow/hung extraction can delay disk cleanup but can never
 * reach the live catalog past the deadline. A genuine rejection from
 * `promise` (a real parse error, not a timeout) is re-thrown as-is — kept
 * DISTINCT from a timeout, so the caller's own try/catch reports "malformed
 * upload" rather than misreporting a parse error as a timeout.
 */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<{ ok: true; value: T } | { ok: false; reason: 'timeout' }> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve({ ok: false, reason: 'timeout' });
    }, ms);
    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ ok: true, value });
      },
      (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

/**
 * Mounts `POST /catalogues/:catalogueId/songs` — the authenticated,
 * owner-only, in-app song-upload trust surface (infrastructure.md "In-App
 * Authoring" / "Upload trust surface"; T008/T009/T010). Gate one:
 * `CatalogueOwnership` (403 for a non-owner, 401 for anonymous), then the
 * target catalogue's directory must exist (404 otherwise; F002). Gate two,
 * independent of who's uploading: a request body size limit and a staged,
 * never-live-until-validated write, and a parse timeout on the pipeline's
 * extraction stage — defending against a legitimate owner's account
 * submitting a malformed or oversized file, deliberately or not. On success,
 * the validated song directory is moved from staging into
 * `<catalogRoot>/<catalogueId>/<song-slug>/` and `rescanAndBroadcastCatalog` fires; on ANY failure (oversized, malformed
 * upload, parse error, timeout), the staged file/output is discarded and
 * nothing reaches the live catalog directory or triggers a re-broadcast.
 */
export function createSongUploadRequestHandler(opts: SongUploadRouteOptions): (req: IncomingMessage, res: ServerResponse) => boolean {
  const {
    ctx,
    catalogRoot,
    maxUploadBytes = DEFAULT_MAX_UPLOAD_BYTES,
    parseTimeoutMs = DEFAULT_PARSE_TIMEOUT_MS,
    songUploadEnabled = true,
  } = opts;

  async function handle(catalogueId: string, req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    // T014: checked FIRST, before auth/ownership — a disabled route (public
    // deployment, pre-real-ToS) responds unavailable uniformly, revealing
    // nothing about auth state to an unauthenticated prober either.
    if (!songUploadEnabled) {
      json(res, 503, { error: 'song upload is not available' });
      req.resume();
      return;
    }

    // 401/403 drain any body the client sends anyway.
    if (!(await requireOwner(ctx.accountStore, req, res, catalogueId))) return;

    // F002 / constitution IX: the URL's catalogue id decides where the song
    // is written, so it must name an existing catalogue directory. Checked
    // on disk, not in the catalog store, which skips an empty public catalogue.
    // After the owner gate, so a non-owner can't probe which ids exist.
    const catalogueDir = await resolveCatalogueDir(catalogRoot, catalogueId);
    if (!catalogueDir) {
      json(res, 404, { error: 'catalogue not found' });
      req.resume();
      return;
    }

    const artist = url.searchParams.get('artist')?.trim();
    const title = url.searchParams.get('title')?.trim();
    // T015: the same submitter identifier the CLI's `record-consent` prompts
    // for — required here too, since an in-app upload has no operator to run
    // that CLI step afterward (datamodel.md Consent Record).
    const submitterName = url.searchParams.get('submitterName')?.trim();
    if (!artist || !title || !submitterName) {
      json(res, 400, { error: 'artist, title, and submitterName query params are required' });
      req.resume();
      return;
    }

    // T010: reject (not sanitize) control/HTML-char/over-length input in
    // artist/title/submitterName, same contract as every other validated
    // surface (infrastructure.md Input Validation). artist/title also pass
    // an allow-list with no path separators (F001, constitution IX), since
    // buildStagedFilename(artist, title) below builds a filesystem path
    // from them.
    if (!validateSongTextField(artist).ok) {
      json(res, 400, { error: 'artist is invalid' });
      req.resume();
      return;
    }
    if (!validateSongTextField(title).ok) {
      json(res, 400, { error: 'title is invalid' });
      req.resume();
      return;
    }
    if (!validateField(submitterName, FIELD_MAX_LENGTH).ok) {
      json(res, 400, { error: 'submitterName is invalid' });
      req.resume();
      return;
    }

    // Async fs throughout the request path, so one upload never blocks the
    // event loop for every other client.
    const stagingRoot = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'sts-upload-'));
    const stagingCatalogRoot = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'sts-upload-catalog-'));
    try {
      // The allow-list above already keeps artist/title to one path segment;
      // resolveUnder confirms it (constitution IX).
      const gpPath = resolveUnder(stagingRoot, buildStagedFilename(artist, title));
      const staged = await stageUpload(req, gpPath, maxUploadBytes);
      if (!staged.ok) {
        json(res, staged.reason === 'too-large' ? 413 : 400, { error: staged.reason === 'too-large' ? 'upload too large' : 'upload stream error' });
        return;
      }

      // On timeout, `raced.ok` is false and we return here — the move step
      // below never runs, so a late-resolving extraction (if it ever
      // completes) can only write into the now-orphaned staging dirs this
      // function's `finally` cleans up, never into the live catalog.
      const raced = await withTimeout(extractLyrics(gpPath, stagingCatalogRoot, { artist, title }), parseTimeoutMs);
      if (!raced.ok) {
        json(res, 504, { error: 'pipeline parse timed out' });
        return;
      }

      // extractLyrics succeeded — move its staged output (never the live
      // catalog until this point) into the real catalog directory.
      const songSlug = (await fs.promises.readdir(stagingCatalogRoot))[0];
      if (!songSlug) {
        json(res, 500, { error: 'pipeline produced no output' });
        return;
      }
      // The pipeline slugifies artist-title to ASCII; a title with no ASCII
      // letters or digits yields no usable song id (constitution IX).
      const stagedSongDir = path.join(stagingCatalogRoot, songSlug);
      if (!isValidSlug(songSlug) || !(await fs.promises.stat(stagedSongDir)).isDirectory()) {
        json(res, 400, { error: 'artist and title must contain some letters or digits (a–z, 0–9) to form a song id' });
        return;
      }
      // F036: song ids are global, so refuse one another catalogue already uses.
      if (await songIdTakenElsewhere(catalogRoot, catalogueId, songSlug)) {
        json(res, 409, { error: `song id "${songSlug}" is already used by a song in another catalogue; change the artist or title` });
        return;
      }
      // F002: into the target catalogue, never the flat top level (the
      // public `default` catalogue).
      const destDir = resolveUnder(catalogueDir, songSlug);
      await fs.promises.rm(destDir, { recursive: true, force: true }); // re-upload of the same song to this catalogue overwrites cleanly
      await fs.promises.rename(stagedSongDir, destDir);

      // T015: same shape/writer the CLI's `record-consent` uses (datamodel.md
      // Consent Record) — one format, two entry points, not a second
      // implementation. Written into the LIVE directory, after the move, so a
      // discarded/staged-only upload never gets a consent record either.
      await recordConsent(catalogueDir, songSlug, submitterName);

      await rescanAndBroadcastCatalog(ctx);

      json(res, 200, { ok: true, songId: songSlug });
    } catch (err) {
      // Malformed .gp / parse error (T010's other required failure mode):
      // nothing was moved into the live catalog — only staging is touched.
      console.error('[song-upload] pipeline extraction failed:', err instanceof Error ? err.message : err);
      json(res, 400, { error: 'malformed or unparseable upload' });
    } finally {
      // Fallback net: every explicit branch above already sent a response;
      // this only fires if some future edit adds a branch that forgets to.
      if (!res.headersSent) json(res, 500, { error: 'internal error' });
      cleanup(stagingRoot);
      cleanup(stagingCatalogRoot);
    }
  }

  return (req, res) => {
    if (req.method !== 'POST') return false;
    const url = new URL(req.url ?? '/', 'http://localhost');
    const m = url.pathname.match(ROUTE);
    if (!m) return false;

    handle(decodeURIComponent(m[1]), req, res, url).catch((err) => fail(res, err, 'song-upload'));
    return true;
  };
}
