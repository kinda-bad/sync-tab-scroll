import type { CatalogSyncConfig } from '../config.js';
import type { HandlerContext } from '../context.js';
import { rescanAndBroadcastCatalog } from './authoring-rescan.js';
import { CatalogSyncer, syncCatalog, type CatalogSource } from './catalog-sync.js';
import { createGitHubCatalogSource } from './github-catalog-source.js';

/**
 * Wires the catalog sync (feature catalog-sync-from-github): each run syncs
 * `catalogRoot` from the configured repo's branch, then, if anything changed,
 * rescans the catalog and re-broadcasts it to sessions whose visible songs
 * changed, as an in-app upload does. Every run is logged.
 */
export function createCatalogSync(
  ctx: HandlerContext,
  catalogRoot: string,
  config: CatalogSyncConfig,
  source: CatalogSource = createGitHubCatalogSource({ repo: config.repo, branch: config.branch, token: config.githubToken }),
  log: (message: string) => void = (m) => console.log(m),
): CatalogSyncer {
  return new CatalogSyncer(async () => {
    const result = await syncCatalog(catalogRoot, source);
    const changed = result.written.length + result.deleted.length;
    log(
      `[catalog-sync] ${config.repo}@${result.commit.slice(0, 7)}: ${result.written.length} written, ${result.deleted.length} deleted` +
        (result.backedUp.length ? `, ${result.backedUp.length} backed up first (${result.backedUp.join(', ')})` : ''),
    );
    if (changed > 0) await rescanAndBroadcastCatalog(ctx);
  }, log);
}
