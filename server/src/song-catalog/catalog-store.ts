import { loadCatalog, type LoadedCatalog } from './catalog-loader.js';
import { createFileLinks, type FileLinks } from './file-links.js';

/**
 * The server's one in-memory catalog (constitution I; infrastructure.md
 * "Mutation model"), owned alongside `SessionStore`. It holds the latest scan
 * and is its only writer: `rescan()` replaces the scan after an authoring
 * write, and every reader calls `get()` at the moment it needs the catalog,
 * so WS handlers and HTTP routes always see the same, current value. The
 * scan itself stays pure (`loadCatalog`); the store only decides when to run
 * it. `LoadedCatalog` is read-only, so a reader can't edit the shared value
 * behind the store's back.
 */
export class CatalogStore {
  private current: LoadedCatalog;
  /** The last queued rescan; the next one starts after it settles. */
  private queue: Promise<void> = Promise.resolve();
  /** Signs and checks links to private catalogues' files, with a secret made when the store is (plan-private-catalogue-file-access). */
  readonly fileLinks: FileLinks = createFileLinks();

  /** `initial` is served until the first `rescan()`; `scan` runs on every `rescan()`. */
  constructor(
    private readonly scan: () => Promise<LoadedCatalog>,
    initial: LoadedCatalog,
  ) {
    this.current = initial;
  }

  /** A store whose initial catalog is one run of `scan`. */
  static async load(scan: () => Promise<LoadedCatalog>): Promise<CatalogStore> {
    return new CatalogStore(scan, await scan());
  }

  /** A store that scans `catalogRoot`, applying the consent gate (infrastructure.md Song Consent Gate) to every scan. */
  static fromDisk(catalogRoot: string, requireSongConsent = false): Promise<CatalogStore> {
    return CatalogStore.load(() => loadCatalog(catalogRoot, requireSongConsent));
  }

  /** The current catalog. Read it when needed rather than holding on to it: a rescan replaces it. */
  get(): LoadedCatalog {
    return this.current;
  }

  /**
   * Re-scans and replaces the held catalog. The scan is async (it runs in
   * the upload request path), so rescans are queued and run one at a time:
   * a slow earlier scan can never land after, and overwrite, a later one. A
   * failed scan rejects this call and leaves the previous catalog in place.
   */
  rescan(): Promise<void> {
    const run = this.queue.then(async () => {
      this.current = await this.scan();
    });
    this.queue = run.catch(() => {});
    return run;
  }
}
