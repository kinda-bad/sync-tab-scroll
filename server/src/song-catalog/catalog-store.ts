import { loadCatalog, type LoadedCatalog } from './catalog-loader.js';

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

  /** `scan` is called now and on every `rescan()`. */
  constructor(private readonly scan: () => LoadedCatalog) {
    this.current = scan();
  }

  /** A store that scans `catalogRoot`, applying the consent gate (infrastructure.md Song Consent Gate) to every scan. */
  static fromDisk(catalogRoot: string, requireSongConsent = false): CatalogStore {
    return new CatalogStore(() => loadCatalog(catalogRoot, requireSongConsent));
  }

  /** The current catalog. Read it when needed rather than holding on to it: a rescan replaces it. */
  get(): LoadedCatalog {
    return this.current;
  }

  /** Re-scans and replaces the held catalog. */
  rescan(): void {
    this.current = this.scan();
  }
}
