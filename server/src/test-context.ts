import { NullAccountStore } from './accounts/null-store.js';
import { ConnectionRegistry } from './connections.js';
import type { HandlerContext } from './context.js';
import type { LoadedCatalog } from './song-catalog/catalog-loader.js';
import { CatalogStore } from './song-catalog/catalog-store.js';
import { SessionStore } from './session/session-store.js';

/**
 * Test fixture: a `HandlerContext` with fresh in-memory services, an empty
 * catalog and the account layer off, so a test names only what it cares
 * about. Shared by the handler, session and route tests.
 */
export function makeTestContext(overrides: Partial<HandlerContext> & { catalog?: LoadedCatalog } = {}): HandlerContext {
  const { catalog = { catalogues: [], songs: [] }, ...rest } = overrides;
  return {
    sessionStore: new SessionStore(),
    connections: new ConnectionRegistry(),
    accountStore: new NullAccountStore(),
    catalogStore: new CatalogStore(async () => catalog, catalog),
    ...rest,
  };
}
