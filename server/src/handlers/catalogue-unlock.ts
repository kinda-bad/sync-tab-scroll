import * as crypto from 'node:crypto';
import { promisify } from 'node:util';
import type { WebSocket } from 'ws';
import { CATALOGUE_KEY_HASH_BYTES, type ClientMessage } from '@sync-tab-scroll/shared';
import { broadcastSessionState } from '../session/session-broadcast.js';
import type { HandlerContext } from '../context.js';
import { withHostSession } from './with-session.js';
import { visibleCatalog } from '../song-catalog/visible-catalog.js';
import { validateActivationKey } from '../input-validation.js';

const scrypt = promisify(crypto.scrypt) as (password: string, salt: string, keylen: number) => Promise<Buffer>;

/**
 * True when `key` hashes (with `salt`) to `storedHashHex`. Uses async
 * `crypto.scrypt`, since this runs in the WS request path and a sync hash
 * would stall every other client (F013), and `crypto.timingSafeEqual`
 * (never a plain `===`, to avoid a timing side-channel — datamodel.md
 * Catalogue Activation Key). A stored hash of any length other than
 * `CATALOGUE_KEY_HASH_BYTES` is corrupt and never matches. Hashing to the
 * stored length instead would let a truncated hash accept guessable keys
 * (1 byte: about 1 in 256), and a non-hex hash decodes to no bytes, which
 * would match any key.
 */
async function verifyKey(key: string, salt: string, storedHashHex: string): Promise<boolean> {
  const storedHash = Buffer.from(storedHashHex, 'hex');
  if (storedHash.length !== CATALOGUE_KEY_HASH_BYTES) return false;
  const computed = await scrypt(key, salt, CATALOGUE_KEY_HASH_BYTES);
  return crypto.timingSafeEqual(storedHash, computed);
}

/**
 * Handles a host's `catalogue-unlock { key }` (infrastructure.md Catalogue
 * Activation Key Unlock). Host-only, same authorization pattern as song
 * selection. The message carries **no catalogueId** — a locked catalogue's
 * id/name is never sent to the client — so the server resolves *which*
 * catalogue the key belongs to by trying it against every locked,
 * not-yet-unlocked catalogue and unlocking **every** one whose stored hash
 * matches (one key can open several catalogues, e.g. a series split in two).
 * Public and already-unlocked catalogues are never in that set, so nothing
 * leaks which catalogue ids exist. On success each matched catalogue id is
 * appended to `Session.unlockedCatalogueIds` and two messages are broadcast:
 * the normal `session-state` and a fresh, now-wider `catalog` (via
 * `visibleCatalog`). A key matching nothing is the same terse `error` as a
 * wrong key — the client can't tell "wrong key" from "no such catalogue".
 *
 * PRODUCTION ANNOTATION: no rate limiting or lockout on repeated wrong-key
 * attempts here — the constitution's Production Posture already scopes rate
 * limiting out (infrastructure.md Catalogue Activation Key Unlock). A public
 * deployment gating genuinely valuable content should revisit this.
 */
export function handleCatalogueUnlock(ctx: HandlerContext, socket: WebSocket, message: Extract<ClientMessage, { type: 'catalogue-unlock' }>): Promise<void> {
  return (
    withHostSession(ctx, socket, 'Only the host can unlock a catalogue', async (session, conn) => {
      const keyResult = validateActivationKey(message.key);
      if (!keyResult.ok) {
        ctx.connections.send(socket, { type: 'error', message: 'Activation key is invalid' });
        return;
      }
      const key = keyResult.value;
      const code = session.code;

      // Try the key against every locked, not-yet-unlocked catalogue and take
      // every match. Public catalogues (no salt/hash) and already-unlocked ones are
      // excluded from the set, and every candidate is hashed (in parallel, no
      // early exit), so nothing leaks which catalogues exist.
      const unlocked = new Set(session.unlockedCatalogueIds);
      const candidates = ctx.catalogStore.get().catalogues.filter((c) => !c.public && !!c.salt && !!c.hash && !unlocked.has(c.id));
      const verdicts = await Promise.all(candidates.map((c) => verifyKey(key, c.salt!, c.hash!)));
      const matched = candidates.filter((_, i) => verdicts[i]);
      if (matched.length === 0) {
        ctx.connections.send(socket, { type: 'error', message: 'Incorrect activation key' });
        return;
      }

      // The session may have ended, or a concurrent unlock with the same key
      // may have landed, while the hashes ran: re-read it, and broadcast only
      // when something was actually added. Recorded as the key-typed slice
      // too (a sticky session fact that survives host change, §13 S4),
      // distinct from the membership-derived slice re-derived on host change
      // (membership-unlock.ts).
      const live = ctx.sessionStore.get(code);
      if (!live) return;
      const added = ctx.sessionStore.unlockCatalogues(
        code,
        matched.map((c) => c.id),
        { viaKey: true },
      );
      if (added.length > 0) {
        broadcastSessionState(ctx, live);
        ctx.connections.broadcast(code, () => ({ type: 'catalog', ...visibleCatalog(ctx.catalogStore.get(), live, [], ctx.catalogStore.fileLinks) }));
      }

      // Persist the unlock for a logged-in host (infrastructure.md "Persisting the
      // unlock"). The connection already carries the resolved userId from the WS
      // upgrade (T011) — read it from the registry, never re-resolve the cookie. An
      // anonymous host (userId null) persists nothing, exactly as before accounts.
      // The write is BEST-EFFORT (§13 S7): the live-session unlock above already
      // succeeded and broadcast; if the store is unavailable/errors the membership
      // just isn't remembered for next time — never a crash. It records the
      // catalogue's CURRENT epoch (§13 S5) keyed on the stable catalogue id (§13 S8).
      if (conn.userId) {
        for (const catalogue of matched) {
          const keyEpoch = catalogue.epoch ?? 1;
          void ctx.accountStore
            .upsertMembership({ userId: conn.userId, catalogueId: catalogue.id, grantedVia: 'key', keyEpoch })
            .catch((err) => console.error('[catalogue-unlock] best-effort membership write failed:', err instanceof Error ? err.message : err));
        }
      }
    }) ?? Promise.resolve()
  ).catch((err) => {
    // A hash error is the server's fault, not a wrong key; log it and give the host the same terse error.
    console.error('[catalogue-unlock] failed:', err instanceof Error ? err.message : err);
    ctx.connections.send(socket, { type: 'error', message: 'Incorrect activation key' });
  });
}
