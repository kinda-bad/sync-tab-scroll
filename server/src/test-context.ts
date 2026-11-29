import { NullAccountStore } from './accounts/null-store.js';
import { ConnectionRegistry } from './connections.js';
import type { HandlerContext } from './context.js';
import { SessionStore } from './session/session-store.js';

/**
 * Test fixture: a `HandlerContext` with fresh in-memory services, an empty
 * catalog and the account layer off, so a test names only what it cares
 * about. Shared by the handler, session and route tests.
 */
export function makeTestContext(overrides: Partial<HandlerContext> = {}): HandlerContext {
  return {
    sessionStore: new SessionStore(),
    connections: new ConnectionRegistry(),
    accountStore: new NullAccountStore(),
    catalog: { catalogues: [], songs: [] },
    ...overrides,
  };
}
