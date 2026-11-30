import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * Catalog sync (feature catalog-sync-from-github; infrastructure.md "Catalog
 * sync"): brings `CATALOG_ROOT` in line with the catalog repo's branch head,
 * downloading only files whose content differs and deleting only files a
 * previous sync wrote. Files git doesn't track (recordings, songs uploaded in
 * the app, local backups) are never touched. Where the files come from is the
 * `CatalogSource` seam (GitHub in production, `github-catalog-source.ts`).
 */

/** Written in the catalog root after every sync: the commit synced and every path it wrote, with its blob hash. The basis for deletions and backups. */
export const MANIFEST_FILE = '.catalog-sync.json';
/**
 * Copies of files a sync was about to overwrite or delete that weren't exactly
 * what the previous sync wrote (an in-app upload at a path git tracks, a fix
 * made by hand on the server, anything before the first sync). A file the
 * previous sync wrote and nobody changed isn't copied: git has that version.
 * One directory per sync that copied anything, `<time>-<commit>`.
 */
export const BACKUP_DIR = '.catalog-sync-backups';
/** How many backup directories to keep, newest first. */
export const BACKUPS_KEPT = 20;
/** Staged downloads, inside the catalog root so each can be renamed into place on the same filesystem. */
export const STAGING_DIR = '.catalog-sync-staging';

export interface SourceFile {
  /** Repo-relative path, `/`-separated. */
  path: string;
  /** Git blob hash of the file's content. */
  sha: string;
}

/** Where the catalog's files come from. */
export interface CatalogSource {
  /** The commit the branch points to now. */
  headCommit(): Promise<string>;
  /** Every regular file in `commit` (no symlinks or submodules). */
  listFiles(commit: string): Promise<SourceFile[]>;
  /** A blob's content by its git hash. */
  readBlob(sha: string): Promise<Buffer>;
}

export interface SyncResult {
  commit: string;
  /** Paths written (new or changed), sorted. */
  written: string[];
  /** Paths deleted, sorted. */
  deleted: string[];
  /** Paths copied to the backup directory before being overwritten or deleted, sorted. */
  backedUp: string[];
}

interface Manifest {
  commit: string;
  /** Path -> blob hash, as written. */
  files: Record<string, string>;
}

/** Git's blob hash: SHA-1 of `blob <size>\0<content>` (what `git hash-object` prints). */
export function gitBlobSha(data: Buffer): string {
  return crypto.createHash('sha1').update(`blob ${data.length}\0`).update(data).digest('hex');
}

/**
 * Paths a sync never writes: any with a segment starting with `.` (repo
 * housekeeping such as `.gitignore`, and this module's own files), and any
 * file at the repo's top level. Catalog assets always sit in a song or
 * catalogue directory; top-level files are the repo's own docs (some
 * private), which `/catalog/` would otherwise serve.
 */
function isSkipped(p: string): boolean {
  return !p.includes('/') || p.split('/').some((segment) => segment.startsWith('.'));
}

/** A repo path is safe when it is relative, `/`-separated, and has no empty, `.` or `..` segment (constitution IX). */
function assertSafePath(p: string): void {
  const segments = p.split('/');
  if (p.includes('\\') || p.includes('\0') || path.isAbsolute(p) || segments.some((s) => s === '' || s === '.' || s === '..')) {
    throw new Error(`catalog sync refused: unsafe path ${JSON.stringify(p)}`);
  }
}

function readManifest(root: string): Manifest | null {
  try {
    const value: unknown = JSON.parse(fs.readFileSync(path.join(root, MANIFEST_FILE), 'utf8'));
    const files = value && typeof value === 'object' ? (value as Manifest).files : undefined;
    if (files && typeof files === 'object' && !Array.isArray(files) && Object.values(files).every((sha) => typeof sha === 'string')) {
      return value as Manifest;
    }
  } catch {
    // No manifest (first sync) or an unreadable one: treat as none, so nothing is deleted.
  }
  return null;
}

async function localSha(file: string): Promise<string | null> {
  try {
    return gitBlobSha(await fs.promises.readFile(file));
  } catch {
    return null;
  }
}

/** Removes now-empty directories from `dir` up to (not including) `root`. */
async function pruneEmptyDirs(root: string, dir: string): Promise<void> {
  while (dir !== root && dir.startsWith(root + path.sep)) {
    try {
      await fs.promises.rmdir(dir);
    } catch {
      return; // not empty (or gone): stop
    }
    dir = path.dirname(dir);
  }
}

/** `2026-12-01T10:00:00.000Z` -> `2026-12-01T10-00-00-000Z`: sortable and safe as a directory name. */
function stamp(date: Date): string {
  return date.toISOString().replace(/[:.]/g, '-');
}

async function pruneBackups(root: string): Promise<void> {
  const dir = path.join(root, BACKUP_DIR);
  const entries = (await fs.promises.readdir(dir)).sort();
  for (const old of entries.slice(0, Math.max(0, entries.length - BACKUPS_KEPT))) {
    await fs.promises.rm(path.join(dir, old), { recursive: true, force: true });
  }
}

export async function syncCatalog(root: string, source: CatalogSource, now: () => Date = () => new Date()): Promise<SyncResult> {
  root = path.resolve(root);
  if (fs.existsSync(path.join(root, '.git'))) {
    throw new Error(`catalog sync refused: ${root} contains .git (a local checkout, not a deployed catalog)`);
  }

  const commit = await source.headCommit();
  const listed = await source.listFiles(commit);
  for (const f of listed) assertSafePath(f.path);
  const files = listed.filter((f) => !isSkipped(f.path));

  const previous = readManifest(root)?.files ?? {};
  const current = new Set(files.map((f) => f.path));
  const toDelete = Object.keys(previous)
    .filter((p) => !current.has(p) && !isSkipped(p))
    .sort();
  for (const p of toDelete) assertSafePath(p);

  // A file is backed up before it's replaced or deleted unless it's exactly what the previous sync wrote.
  const changed: SourceFile[] = [];
  const toBackUp: string[] = [];
  for (const f of files) {
    const sha = await localSha(path.join(root, f.path));
    if (sha === f.sha) continue;
    changed.push(f);
    if (sha !== null && sha !== previous[f.path]) toBackUp.push(f.path);
  }
  for (const p of toDelete) {
    const sha = await localSha(path.join(root, p));
    if (sha !== null && sha !== previous[p]) toBackUp.push(p);
  }
  toBackUp.sort();

  const staging = path.join(root, STAGING_DIR);
  await fs.promises.rm(staging, { recursive: true, force: true });
  try {
    // Stage every changed file first: a failed download or hash mismatch leaves the catalog untouched.
    if (changed.length > 0) await fs.promises.mkdir(staging, { recursive: true });
    const staged = new Map<string, string>();
    for (const [i, f] of changed.entries()) {
      const data = await source.readBlob(f.sha);
      if (gitBlobSha(data) !== f.sha) throw new Error(`catalog sync refused: content of ${f.path} doesn't match its hash`);
      const stagedFile = path.join(staging, String(i));
      await fs.promises.writeFile(stagedFile, data);
      staged.set(f.path, stagedFile);
    }

    if (toBackUp.length > 0) {
      const backup = path.join(root, BACKUP_DIR, `${stamp(now())}-${commit.slice(0, 7)}`);
      for (const p of toBackUp) {
        await fs.promises.mkdir(path.dirname(path.join(backup, p)), { recursive: true });
        await fs.promises.copyFile(path.join(root, p), path.join(backup, p));
      }
      await pruneBackups(root);
    }

    for (const [p, stagedFile] of staged) {
      const dest = path.join(root, p);
      await fs.promises.mkdir(path.dirname(dest), { recursive: true });
      await fs.promises.rename(stagedFile, dest);
    }

    for (const p of toDelete) {
      const file = path.join(root, p);
      await fs.promises.rm(file, { force: true });
      await pruneEmptyDirs(root, path.dirname(file));
    }

    const manifest: Manifest = { commit, files: Object.fromEntries(files.map((f) => [f.path, f.sha]).sort(([a], [b]) => (a < b ? -1 : 1))) };
    await fs.promises.writeFile(path.join(root, MANIFEST_FILE), JSON.stringify(manifest, null, 2) + '\n');
    return { commit, written: changed.map((f) => f.path).sort(), deleted: toDelete, backedUp: toBackUp };
  } finally {
    await fs.promises.rm(staging, { recursive: true, force: true });
  }
}

/**
 * Runs syncs one at a time. A request while one runs queues at most one more,
 * which syncs the branch as it is by then, so a burst of pushes costs two
 * runs at most. A failed run is logged; later requests still run.
 */
export class CatalogSyncer {
  private running: Promise<void> | null = null;
  private pending = false;
  private disposed = false;

  constructor(
    private readonly run: () => Promise<void>,
    private readonly log: (message: string) => void,
  ) {}

  request(): void {
    if (this.disposed) return;
    if (this.running) {
      this.pending = true;
      return;
    }
    this.running = this.loop();
  }

  /** Resolves once no sync is running or queued. */
  idle(): Promise<void> {
    return this.running ?? Promise.resolve();
  }

  dispose(): void {
    this.disposed = true;
    this.pending = false;
  }

  private async loop(): Promise<void> {
    do {
      this.pending = false;
      try {
        await this.run();
      } catch (err) {
        this.log(`[catalog-sync] sync failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    } while (this.pending && !this.disposed);
    this.running = null;
  }
}
